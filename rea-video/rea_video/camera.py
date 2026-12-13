"""The camera's path through each shot, read by a model that watches the clip.

A one-word move ("push in") cannot carry a take that pushes in, orbits behind
the subject and rises: a remake made from it loses the move. This pass asks a
reader that really opens the video (``REA_VLM_VIDEO_READER``) for the path as
timed segments. The clip is slowed down first: such readers look at about one
frame a second, which misses a fast swing.
"""

from __future__ import annotations

import contextvars
import hashlib
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from .util import LOG

SLOW = 2.0
MIN_SECONDS = 1.0
MAX_SECONDS = 60.0

PROMPT = """这个视频是原片一个镜头放慢 {slow:g} 倍后的样子（共 {seconds:.1f} 秒）。只分析摄像机（镜头）怎么动，不管内容讲什么。
按时间顺序分段写出整段的运镜：
- 每段写起止秒数（就用这个放慢后视频里的秒数）、运镜（可以组合，例如「推近+环绕」「拉远+升起」「下摇+横移」；可用：固定、推、拉、左右摇、上下摇、左右移、升、降、环绕（写顺/逆时针和大约绕了多少度）、跟随、滚转、变焦、手持晃动、甩镜）、方向和幅度（例如「推到脸部大特写」「绕到主体背后约 180 度」）、速度（慢/中/快/加速/减速）、这段开始和结束时的景别与机位角度。
- 主体自己在动、镜头没动的，写固定；画面完全不动（定格）的写「定格」。
- 中间有切镜或转场就在那里分段并写明；没有就是一镜到底。
最后用一句英文写出整段运镜路线（给视频生成模型照着做的，秒数换算回原速，即除以 {slow:g}）。
只输出 JSON：{{"one_take": true/false, "segments": [{{"start": 0, "end": 0, "move": "…", "detail": "…", "speed": "…", "from": "景别/角度", "to": "景别/角度"}}], "path_en": "…"}}"""


def _strip(video: Path, t: float, out: Path) -> Path:
    """STRIP_FRAMES frames around ``t`` side by side, left to right."""
    if out.is_file():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    start = max(0.0, t - STRIP_FRAMES / 2 / STRIP_FPS)
    subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-ss", f"{start:.3f}", "-t", f"{STRIP_FRAMES / STRIP_FPS:.3f}",
                    "-i", str(video), "-vf", f"fps={STRIP_FPS:g},scale=240:-2,tile={STRIP_FRAMES}x1", "-frames:v", "1",
                    "-y", str(out)], capture_output=True, check=True)
    if not out.is_file():
        raise RuntimeError(f"no frames around {t:.2f}s")
    return out


def _slowed(video: Path, start: float, end: float, out: Path) -> Path:
    if not out.is_file():
        out.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.3f}", "-t", f"{end - start:.3f}", "-i", str(video),
                        "-an", "-vf", f"setpts={SLOW}*PTS,scale=-2:480", "-r", "30", "-c:v", "libx264", "-crf", "26",
                        "-preset", "fast", str(out)], check=True)
    return out


def wanted(shot: dict) -> bool:
    """Long enough for the camera to move, short enough to read as one clip."""
    return MIN_SECONDS <= float(shot["end"]) - float(shot["start"]) <= MAX_SECONDS


def _clean(raw: dict, start: float) -> dict | None:
    segments = []
    for item in raw.get("segments") or []:
        if not isinstance(item, dict):
            continue
        try:
            a, b = float(item.get("start")) / SLOW, float(item.get("end")) / SLOW
        except (TypeError, ValueError):
            continue
        segments.append({"start": round(start + a, 2), "end": round(start + b, 2),
                         **{k: str(item.get(k) or "").strip() for k in ("move", "detail", "speed", "from", "to")}})
    if not segments:
        return None
    return {"segments": segments, "one_take": bool(raw.get("one_take", True)),
            "path_en": str(raw.get("path_en") or "").strip(), "by": raw.get("_model", "")}


def path_tasks(reader, video: Path, shots: list[dict], out: Path):
    """One task per shot long enough to move, each setting ``shot["camera_path"]``, and a function giving the counts for
    the analysis block once they have run: the caller runs them alongside its other reads."""

    asked = [s for s in shots if wanted(s)]
    errors: list[str] = []

    def one(shot: dict) -> None:
        start, end = float(shot["start"]), float(shot["end"])
        tag = hashlib.sha1(f"{video.resolve()}:{start:.3f}:{end:.3f}".encode()).hexdigest()[:10]
        try:
            clip = _slowed(video, start, end, out / "camera" / f"{shot.get('id', tag)}_{tag}.mp4")
            raw = reader.ask_json(PROMPT.format(slow=SLOW, seconds=(end - start) * SLOW), [(clip, "video/mp4")])
        except Exception as exc:  # noqa: BLE001  the breakdown goes on without the path
            errors.append(f"{shot.get('id')}: {str(exc)[:160]}")
            return
        path = _clean(raw if isinstance(raw, dict) else {}, start)
        if path:
            shot["camera_path"] = path

    def summary() -> dict:
        return {"asked": len(asked), "ok": sum(1 for s in asked if s.get("camera_path")), "by": reader.describe(), "errors": errors}

    LOG.info("camera paths: %d shots, by %s", len(asked), reader.describe())
    return [lambda s=s: one(s) for s in asked], summary


def read_paths(reader, video: Path, shots: list[dict], out: Path, workers: int = 3) -> dict:
    """Sets ``shot["camera_path"]`` on every shot long enough to move; returns counts for the analysis block."""

    tasks, summary = path_tasks(reader, video, shots, out)
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        for fut in [pool.submit(contextvars.copy_context().run, t) for t in tasks]:
            fut.result()
    return summary()


CUT_PROMPT = """看图片的人怀疑原片里有 {n} 处切镜。每张图是一处：从左到右是这一处前后连着的 {frames} 帧，相邻两帧隔 {gap:.3f} 秒，图 k 是第 k 处。
逐张判断：是不是有相邻两帧之间画面整个换掉了（换了机位、景别、场景或主体，前一帧的画面在后一帧里接不上），那是切镜；
画面是连着变过去的就不是：快速运镜（推拉、环绕、甩镜）、东西飞进飞出、特效或光效浮现、图形和字幕出现或变了、人或物在动。
叠化、闪白这类转场也算切镜。
只输出 JSON：{{"points": [{{"k": 图的序号, "cut": true/false, "why": "一句话"}}]}}"""
STRIP_FRAMES = 6
STRIPS_PER_CALL = 8
STRIP_FPS = 15.0
CUT_PAD = 1.5
CUT_SPAN = 8.0


HARD_RATIO = 8.0   # the change at the cut, over the usual frame-to-frame change around it
HARD_CHANGE = 0.1  # and large in itself (mean gray change, 0..1): a flicker in a still shot is not a cut
AROUND = 4         # frames either side the usual change is taken from: a cut is one frame, a move spans several


def hard_cut(track, frame: int) -> bool:
    """A cut the pixels settle: the picture jumps between two frames far more than in the frames right next to them.
    A fast camera move changes several frames in a row a lot, a dissolve changes each frame a little: neither
    passes, both are left to the watcher."""
    diffs = getattr(track, "pix_diff", None)
    if diffs is None or not 0 < frame < len(diffs):
        return False
    lo, hi = max(1, frame - AROUND), min(len(diffs), frame + AROUND + 1)
    near = range(max(lo, frame - 2), min(hi, frame + 3))
    peak = max(near, key=lambda i: float(diffs[i]))
    rest = [float(diffs[i]) for i in range(lo, hi) if abs(i - peak) > 1]
    if not rest:
        return False
    usual = float(np.median(rest))
    return float(diffs[peak]) >= HARD_CHANGE and float(diffs[peak]) >= HARD_RATIO * max(usual, 0.004)


COVER_CUT = 0.9     # share of the frame that jumps at a cut: nearly all of it
COVER_PART = 0.5    # below this only a part of the frame changed
KEEP_CUT = 0.2      # at a cut, no more than this share of the frame before is seen again in the next frames
STEP_SUDDEN = 3.0   # a part of the frame that jumps at once (its change over the usual change) may be a jump cut


def _grid_changed(a, b, grid: int = 6, level: float = 18.0) -> float:
    """Share of a grid's cells whose mean change between two frames is past ``level`` (0..255)."""
    d = np.abs(a.astype(np.float32) - b.astype(np.float32)).mean(axis=2)
    h, w = d.shape
    cells = [d[y * h // grid:(y + 1) * h // grid, x * w // grid:(x + 1) * w // grid].mean() for y in range(grid) for x in range(grid)]
    return float(np.mean(np.array(cells) > level))


def pixel_verdicts(video: Path, cuts: list[dict]) -> dict[float, bool]:
    """Cut (True) or not (False) for the points the pixels settle, from the frames right around each one; points left
    out are for a reader to look at."""
    import cv2

    out: dict[float, bool] = {}
    cap = cv2.VideoCapture(str(video))
    try:
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        for cut in cuts:
            first = max(0, int(round(cut["t"] * fps)) - 12)
            cap.set(cv2.CAP_PROP_POS_FRAMES, first)
            frames = []
            for _ in range(25):
                ok, frame = cap.read()
                if not ok:
                    break
                frames.append(cv2.resize(frame, (192, 108), interpolation=cv2.INTER_AREA))
            if len(frames) < 20:
                continue
            gray = [f.mean(axis=2) for f in frames]
            steps = [0.0] + [float(np.abs(gray[i] - gray[i - 1]).mean()) / 255 for i in range(1, len(gray))]
            k = max(range(8, 17), key=lambda i: steps[i])  # the frame the change lands on, near the point
            usual = float(np.median([steps[i] for i in range(4, min(len(steps), 21)) if abs(i - k) > 1])) or 0.004
            cover = _grid_changed(frames[k - 1], frames[k])
            keep = 1 - min(_grid_changed(frames[k - 2], frames[j]) for j in range(k + 1, min(len(frames), k + 9)))
            if cover >= COVER_CUT and keep <= KEEP_CUT:
                out[cut["t"]] = True
            elif cover < COVER_PART and steps[k] / max(usual, 0.004) < STEP_SUDDEN:
                out[cut["t"]] = False
    finally:
        cap.release()
    return out


def check_cuts(reader, video: Path, cuts: list[dict], duration: float, out: Path, workers: int = 3,
               track=None) -> tuple[list[dict], dict]:
    """Survey cuts that only a look at stills found, checked by a reader that watches the clip around them.

    A fast camera move (an orbit, a whip, a push through clouds) changes the picture as much as a cut does
    from one still to the next; a cut the pixels' own detector found ("tool") is kept as it is."""

    doubtful = [c for c in cuts if c.get("by") != "tool" and c.get("kind", "cut") == "cut"]
    settled = [c for c in doubtful if track is not None and "frame" in c and hard_cut(track, int(c["frame"]))]
    doubtful = [c for c in doubtful if c not in settled]
    # What the pixels around each point settle without asking: the whole frame replaced and not coming back is a
    # cut; a small part of it changing at an ordinary pace (a caption, a fly-in, an effect over a kept background)
    # is not. Only the rest, a part of the frame jumping at once or most of it changing, goes to the reader.
    by_pixels = pixel_verdicts(video, doubtful)
    settled += [c for c in doubtful if by_pixels.get(c["t"]) is True]
    not_cuts = [c["t"] for c in doubtful if by_pixels.get(c["t"]) is False]
    doubtful = [c for c in doubtful if c["t"] not in by_pixels]
    if not doubtful:
        kept = [c for c in cuts if c["t"] not in not_cuts]
        return kept, {"asked": 0, "dropped": sorted(not_cuts), "settled_by_pixels": len(settled), "dropped_by_pixels": len(not_cuts)}
    # each point is its own strip of frames, so any points can share a question: a few strips to a call
    ordered = sorted(doubtful, key=lambda c: c["t"])
    groups = [ordered[i:i + STRIPS_PER_CALL] for i in range(0, len(ordered), STRIPS_PER_CALL)]
    dropped: list[float] = []
    errors: list[str] = []

    def one(group: list[dict]) -> None:
        tag = hashlib.sha1(f"{video.resolve()}:cuts:{group[0]['t']:.3f}:{group[-1]['t']:.3f}".encode()).hexdigest()[:10]
        # The frames right at each point, one after another: a reader that is handed a clip sees it a frame a second
        # or eight frames in all, never the two frames the cut is between, so a move, a fly-in or a caption change
        # looked like a cut one time and not the next.
        try:
            strips = [(_strip(video, c["t"], out / "camera" / f"cutstrip_{tag}_{k}.jpg"), "image/jpeg")
                      for k, c in enumerate(group, start=1)]
        except Exception as exc:  # noqa: BLE001  unchecked cuts stand
            errors.append(str(exc)[:160])
            return
        prompt = CUT_PROMPT.format(n=len(group), frames=STRIP_FRAMES, gap=1 / STRIP_FPS)

        def verdicts(look: int) -> dict[float, bool] | None:
            """One look's answer: each cut of the group, a cut or not (unanswered ones left out)."""
            try:
                # each look is its own question, so a cached answer is not counted twice
                raw = reader.ask_json(prompt + (f"\n（第 {look} 次独立核对）" if look > 1 else ""), strips)
            except Exception as exc:  # noqa: BLE001  unchecked cuts stand
                errors.append(str(exc)[:160])
                return None
            said: dict[float, bool] = {}
            for item in (raw or {}).get("points") or []:
                try:
                    k = int(item.get("k"))
                except (TypeError, ValueError, AttributeError):
                    continue
                if 1 <= k <= len(group) and isinstance(item.get("cut"), bool):
                    said[group[k - 1]["t"]] = item["cut"]
            return said

        # A close call is a coin toss on one look, and the same video then cut differently from one run to the
        # next: a cut is dropped only when most of up to three looks say it is not one.
        looks = [v for v in (verdicts(1), verdicts(2)) if v is not None]
        if len(looks) == 2 and any(looks[0].get(c["t"]) != looks[1].get(c["t"]) for c in group):
            third = verdicts(3)
            if third is not None:
                looks.append(third)
        for cut in group:
            votes = [look[cut["t"]] for look in looks if cut["t"] in look]
            if votes and votes.count(False) * 2 > len(looks):
                dropped.append(cut["t"])

    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        for fut in [pool.submit(contextvars.copy_context().run, one, g) for g in groups]:
            fut.result()
    dropped += not_cuts
    kept = [c for c in cuts if c["t"] not in dropped]
    if dropped:
        LOG.info("camera: %d survey cuts were one moving shot, dropped (%s)", len(dropped), ", ".join(f"{t:.2f}" for t in sorted(dropped)))
    return kept, {"asked": len(doubtful), "dropped": sorted(dropped), "errors": errors, "settled_by_pixels": len(settled),
                  "dropped_by_pixels": len(not_cuts)}
