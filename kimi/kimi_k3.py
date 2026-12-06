"""Minimal client for Moonshot Kimi K3 via NVIDIA's API catalog.

Usage:
    python kimi/kimi_k3.py "Your prompt"
    python kimi/kimi_k3.py "Your prompt" --model moonshotai/kimi-k3.1-pro
    python kimi/kimi_k3.py "What is in this image?" --image https://example.com/pic.jpg

Key: in Claude Code cloud sessions the NVIDIA key is saved as a network secret
that the proxy injects, so no variable is needed. Elsewhere, export
NVIDIA_API_KEY=nvapi-... or put it in kimi/.env. Never hardcode the key.
"""
import argparse
import json
import os
import sys
import time

import requests

INVOKE_URL = "https://integrate.api.nvidia.com/v1/chat/completions"
MODEL = os.environ.get("KIMI_MODEL", "moonshotai/kimi-k3.1-pro")
# Placeholder sent when no key is set: the cloud network proxy replaces it
# with the saved NVIDIA secret. Without such a proxy NVIDIA answers 401.
PROXY_PLACEHOLDER = "proxy-injected"
RETRIES_ON_OVERLOAD = 3


def load_api_key():
    key = os.environ.get("NVIDIA_API_KEY")
    if not key:
        env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
        if os.path.exists(env_path):
            with open(env_path) as f:
                for line in f:
                    if line.strip().startswith("NVIDIA_API_KEY="):
                        key = line.split("=", 1)[1].strip().strip("'\"")
    return key or PROXY_PLACEHOLDER


def post_with_retry(headers, payload, stream):
    """POST, retrying while NVIDIA reports overload (503), with readable errors."""
    for attempt in range(RETRIES_ON_OVERLOAD + 1):
        response = requests.post(INVOKE_URL, headers=headers, json=payload,
                                 stream=stream, timeout=600)
        if response.status_code != 503 or attempt == RETRIES_ON_OVERLOAD:
            break
        time.sleep(5 * (attempt + 1))
    messages = {
        401: "NVIDIA rejected the key (401). Set NVIDIA_API_KEY, or save the key as the "
             "integrate.api.nvidia.com network secret in the cloud environment.",
        403: "NVIDIA refused access (403): the key may lack access to this model.",
        404: f"Model {payload['model']} not found (404). Pick one with --model.",
        410: f"Model {payload['model']} was retired (410). Pick a current one with --model.",
        429: "Rate limited by NVIDIA (429). Wait a little and retry.",
        503: "NVIDIA is overloaded for this model (503) after retries. Try again later "
             "or another model with --model.",
    }
    if response.status_code in messages:
        sys.exit(messages[response.status_code])
    response.raise_for_status()
    return response


def chat(prompt, image_url=None, stream=True, max_tokens=16384,
         temperature=1, reasoning_effort="max", model=MODEL):
    content = [{"type": "text", "text": prompt}]
    if image_url:
        content.append({"type": "image_url", "image_url": {"url": image_url}})

    headers = {
        "Authorization": f"Bearer {load_api_key()}",
        "Accept": "text/event-stream" if stream else "application/json",
    }
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": content}],
        "max_tokens": max_tokens,
        "seed": 0,
        "stream": stream,
        "temperature": temperature,
        "reasoning_effort": reasoning_effort,
    }

    response = post_with_retry(headers, payload, stream)

    if not stream:
        message = response.json()["choices"][0]["message"]
        print(message.get("content") or "")
        return

    # Print the answer text as it streams instead of raw SSE lines.
    for line in response.iter_lines():
        if not line:
            continue
        data = line.decode("utf-8").removeprefix("data: ").strip()
        if data == "[DONE]":
            break
        delta = json.loads(data)["choices"][0].get("delta", {})
        if delta.get("content"):
            print(delta["content"], end="", flush=True)
    print()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Chat with Kimi K3 on NVIDIA NIM")
    parser.add_argument("prompt")
    parser.add_argument("--image", help="optional image URL")
    parser.add_argument("--no-stream", action="store_true")
    parser.add_argument("--effort", default="max", help="reasoning_effort (e.g. low/medium/high/max)")
    parser.add_argument("--max-tokens", type=int, default=16384)
    parser.add_argument("--model", default=MODEL, help=f"NVIDIA model id (default {MODEL})")
    args = parser.parse_args()
    chat(args.prompt, image_url=args.image, stream=not args.no_stream,
         max_tokens=args.max_tokens, reasoning_effort=args.effort, model=args.model)
