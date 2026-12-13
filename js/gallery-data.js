/*
 * Infogentechnix photo gallery.
 *
 * The easy way: sign in at /gallery-admin and upload photos there (needs the site on Vercel).
 * Entries uploaded there are shown first. The examples below show only while nothing has been
 * uploaded and no real entries are listed here.
 *
 * You can also list entries in this file by hand:
 * HOW TO ADD PHOTOS
 * 1. Put the photo files in assets/gallery/ (JPG or WebP, about 1600px wide, under 400 KB each).
 * 2. Add an entry to `entries` below for each event or milestone, newest or oldest first: the
 *    page sorts them by date itself.
 * 3. Delete the four example entries (the ones with `placeholder: true`).
 *
 * ENTRY FIELDS
 *   date        'YYYY-MM-DD', 'YYYY-MM' or 'YYYY'. Leave '' if you don't know it yet ("Date to come").
 *   title       Short headline, e.g. 'Opened our Parramatta office'.
 *   category    One of the keys in `categories` below.
 *   location    Optional, e.g. 'Parramatta, NSW'.
 *   summary     One or two sentences about the event.
 *   photos      List of photos. Each one needs:
 *                 src      Path to the file, e.g. 'assets/gallery/2024-office-opening-1.jpg'
 *                 alt      What the photo shows, for screen readers and search engines.
 *                 caption  Optional line shown under the photo in the viewer.
 *                 width / height  Optional pixel size; helps the page load without jumping.
 *   placeholder true only for the example entries. Remove the examples once real ones are in.
 *
 * Text is shown exactly as written (no HTML). Photos must be on this website (a path like
 * 'assets/gallery/...'); links to other websites are ignored.
 * Use file names without spaces (e.g. 'team-day-2025.jpg').
 */
window.GALLERY = {
  categories: {
    milestone: 'Milestones',
    team: 'Team',
    event: 'Events',
    project: 'Projects',
    community: 'Community'
  },

  entries: [
    {
      placeholder: true,
      date: '',
      title: 'Example: a company milestone',
      category: 'milestone',
      location: '',
      summary: 'Example entry. Replace it with a real milestone, such as the day the company was founded or a new office opened, with its date and photos.',
      photos: [
        { src: 'assets/gallery/placeholder-1.svg', alt: 'Placeholder image', caption: 'Placeholder photo', width: 1600, height: 1000 },
        { src: 'assets/gallery/placeholder-2.svg', alt: 'Placeholder image', caption: 'Placeholder photo', width: 1600, height: 1000 }
      ]
    },
    {
      placeholder: true,
      date: '',
      title: 'Example: the team',
      category: 'team',
      location: '',
      summary: 'Example entry. Replace it with a team photo, a team day or a new starter welcome.',
      photos: [
        { src: 'assets/gallery/placeholder-3.svg', alt: 'Placeholder image', caption: 'Placeholder photo', width: 1600, height: 1000 }
      ]
    },
    {
      placeholder: true,
      date: '',
      title: 'Example: an event or conference',
      category: 'event',
      location: '',
      summary: 'Example entry. Replace it with an expo, partner event, workshop or award night you attended.',
      photos: [
        { src: 'assets/gallery/placeholder-4.svg', alt: 'Placeholder image', caption: 'Placeholder photo', width: 1600, height: 1000 },
        { src: 'assets/gallery/placeholder-1.svg', alt: 'Placeholder image', caption: 'Placeholder photo', width: 1600, height: 1000 },
        { src: 'assets/gallery/placeholder-2.svg', alt: 'Placeholder image', caption: 'Placeholder photo', width: 1600, height: 1000 }
      ]
    },
    {
      placeholder: true,
      date: '',
      title: 'Example: a project launch or community day',
      category: 'project',
      location: '',
      summary: 'Example entry. Replace it with a client project going live, a hardware donation or a community activity.',
      photos: [
        { src: 'assets/gallery/placeholder-2.svg', alt: 'Placeholder image', caption: 'Placeholder photo', width: 1600, height: 1000 }
      ]
    }
  ]
};
