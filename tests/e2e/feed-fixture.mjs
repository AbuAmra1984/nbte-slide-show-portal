// A realistic /api/screen-feed response pointing at generated fixture media.
export function sampleFeed({ withPermanentImage = false, brokenFirst = false } = {}) {
  return {
    server_time: new Date().toISOString(),
    timezone: 'Africa/Lagos',
    ttl_seconds: 900,
    refresh_after_seconds: 540,
    permanent: [
      { id: 1, title: 'Welcome to NBTE', subtitle: 'National Board for Technical Education', alt_text: 'NBTE headquarters', image_url: withPermanentImage ? '/__fixtures/building.png' : null },
      { id: 2, title: 'Promoting Quality Technical Education', subtitle: 'Skills · Standards · National Development', alt_text: '', image_url: null },
    ],
    activities: [
      {
        id: 'a1',
        title: 'Executive Secretary receives delegation on polytechnic accreditation',
        description: 'The Executive Secretary hosted a delegation of rectors to review the 2027 accreditation calendar and new quality-assurance benchmarks for national diploma programmes.',
        event_date: '2026-11-20',
        location: 'NBTE Headquarters, Kaduna',
        duration_seconds: 6,
        items: [
          ...(brokenFirst ? [{ id: 'broken', kind: 'image', mime: 'image/jpeg', caption: '', url: '/__fixtures/does-not-exist.jpg' }] : []),
          { id: 'i1', kind: 'image', mime: 'image/jpeg', caption: 'Opening remarks by the Executive Secretary', url: '/__fixtures/landscape.jpg' },
          { id: 'i2', kind: 'image', mime: 'image/jpeg', caption: '', url: '/__fixtures/portrait.jpg' },
        ],
      },
      {
        id: 'a2',
        title: 'Board meeting: quarterly report',
        description: 'Highlights from the quarterly report presented to the Board.',
        event_date: '2026-11-24',
        location: '',
        duration_seconds: 5,
        items: [
          { id: 'd1', kind: 'pdf', mime: 'application/pdf', caption: 'Quarterly report', url: '/__fixtures/report.pdf' },
          { id: 'v1', kind: 'video', mime: 'video/mp4', caption: 'Workshop highlights', url: '/__fixtures/clip.mp4' },
        ],
      },
    ],
  };
}
