import { Encoder, Profile } from '@garmin/fitsdk';
import { BlobReader, TextReader, Uint8ArrayReader, ZipWriter, BlobWriter } from '@zip.js/zip.js';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseCsv, readActivitiesCsv } from '../src/data/csv';
import { parseFit } from '../src/data/fit';
import { climb, dropStrays, haversine, normalizeRoute } from '../src/data/geo';
import { importFiles } from '../src/data/import';
import { parseGpx, parseTcx } from '../src/data/xml';

const HEAD =
  'Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Max Heart Rate,Filename,Elapsed Time,Moving Time,Distance,Max Speed,Elevation Gain';
const ROW1 = '11,"Jan 5, 2026, 6:12:03 AM","Easy, ""slow"" one",Run,"two\nlines",1900,"5.01",150,activities/21.fit.gz,1900.0,1800.0,5012.3,4,41.5';
const ROW2 = '12,"Mar 9, 2026, 7:00:00 PM",Treadmill,Run,,1500,4.00,,,1500.0,1500.0,4000.0,,';

const gpx = `<?xml version="1.0"?><gpx><metadata><time>2026-02-01T08:00:00Z</time></metadata><trk><name>x</name><type>running</type><trkseg>
${Array.from({ length: 11 }, (_, i) => `<trkpt lon="${7 + i * 0.001}" lat="45"><ele>${100 + i * 5}</ele><time>2026-02-01T08:0${Math.floor((i * 30) / 60)}:${i % 2 ? '30' : '00'}Z</time></trkpt>`).join('\n')}
</trkseg></trk></gpx>`;

function makeFit(): Uint8Array {
  const enc = new Encoder();
  const t0 = new Date('2026-01-05T06:12:03Z');
  enc.writeMesg({ mesgNum: Profile.MesgNum.FILE_ID, type: 'activity', manufacturer: 'development', product: 1, timeCreated: t0, serialNumber: 1 });
  for (let i = 0; i < 50; i++)
    enc.writeMesg({
      mesgNum: Profile.MesgNum.RECORD, timestamp: new Date(t0.getTime() + i * 10000),
      positionLat: Math.round((45 + i * 0.0003) * (2 ** 31 / 180)), positionLong: Math.round((-7 - i * 0.0002) * (2 ** 31 / 180)),
      distance: i * 36, altitude: 200 + i, heartRate: 140,
    });
  enc.writeMesg({ mesgNum: Profile.MesgNum.SESSION, timestamp: t0, startTime: t0, sport: 'running', totalDistance: 1764, totalTimerTime: 490, totalAscent: 49 });
  return enc.close();
}

describe('csv', () => {
  it('handles quotes, commas and line breaks inside fields', () => {
    expect(parseCsv('a,"b ""q"", c","d\ne"\r\n1,2,3')).toEqual([['a', 'b "q", c', 'd\ne'], ['1', '2', '3']]);
  });
  it('reads the exact metre column and UTC dates', () => {
    const [a, b] = readActivitiesCsv([HEAD, ROW1, ROW2].join('\n'))!;
    expect(a).toMatchObject({ id: '11', name: 'Easy, "slow" one', distance: 5012.3, movingTime: 1800, elevation: 41.5 });
    expect(a.date!.toISOString()).toBe('2026-01-05T06:12:03.000Z');
    expect(b).toMatchObject({ filename: '', distance: 4000 });
  });
  it('gives up on headers in another language', () => {
    expect(readActivitiesCsv('ID d’activité,Date\n1,2')).toBeNull();
  });
});

describe('track files', () => {
  it('reads GPX', () => {
    const t = parseGpx(gpx);
    expect(t.points).toHaveLength(11);
    expect(t.points[1]).toEqual([45, 7.001]);
    expect(t.start!.toISOString()).toBe('2026-02-01T08:00:00.000Z');
    expect(t.sport).toBe('running');
    expect(t.distance).toBeCloseTo(786, -1);
    expect(t.movingTime).toBe(300);
    expect(t.elevation).toBe(50);
  });
  it('reads TCX with leading blanks and points without GPS', () => {
    const t = parseTcx(`     <?xml version="1.0"?><Activities><Activity Sport="Running"><Lap StartTime="x"><Track>
      <Trackpoint><Time>2026-02-01T08:00:00Z</Time></Trackpoint>
      <Trackpoint><Time>2026-02-01T08:00:10Z</Time><Position><LatitudeDegrees>45.1</LatitudeDegrees><LongitudeDegrees>-7.5</LongitudeDegrees></Position></Trackpoint>
      </Track></Lap></Activity></Activities>`);
    expect(t.points).toEqual([[45.1, -7.5]]);
    expect(t.sport).toBe('Running');
  });
  it("reads a FIT file written by Garmin's own encoder", () => {
    const t = parseFit(makeFit());
    expect(t.points).toHaveLength(50);
    expect(t.points[49][0]).toBeCloseTo(45.0147, 5);
    expect(t.points[49][1]).toBeCloseTo(-7.0098, 5);
    expect(t.start!.toISOString()).toBe('2026-01-05T06:12:03.000Z');
    expect(t).toMatchObject({ sport: 'Run', distance: 1764, movingTime: 490, elevation: 49 });
  });
  it('keeps the points of a cut-off FIT file', () => {
    const whole = makeFit();
    expect(parseFit(whole.slice(0, whole.length >> 1)).points.length).toBeGreaterThan(10);
  });
});

describe('geometry', () => {
  it('measures distance and climb', () => {
    expect(haversine([0, 0], [0, 1])).toBeCloseTo(111195, -1);
    expect(climb([10, 11, 10, 20, 19, 30])).toBe(21);
  });
  it('fits any route into a unit circle, north up', () => {
    const r = normalizeRoute([[45, 7], [45.01, 7], [45.01, 7.01]], 50)!;
    let far = 0;
    for (let i = 0; i < 50; i++) far = Math.max(far, Math.hypot(r[i * 2], r[i * 2 + 1]));
    expect(far).toBeCloseTo(1, 5);
    expect(r[99]).toBeGreaterThan(r[1]);
    expect(normalizeRoute([[45, 7], [45, 7]], 50)).toBeNull();
  });
  it('drops stray GPS fixes but keeps real gaps', () => {
    const line = Array.from({ length: 40 }, (_, i): [number, number] => [45 + i * 0.0001, 7]);
    const messy = line.slice();
    messy[0] = [44, 7];
    messy[15] = [46, 8];
    messy[16] = [46, 8.001];
    messy[39] = [45, 9];
    expect(dropStrays(messy)).toEqual(line.filter((_, i) => ![0, 15, 16, 39].includes(i)));
    expect(dropStrays(line)).toEqual(line);
    const tunnel = line.map(([a, b], i): [number, number] => [a + (i > 20 ? 0.02 : 0), b]);
    expect(dropStrays(tunnel)).toEqual(tunnel);
  });
  it('survives crossing the date line', () => {
    const r = normalizeRoute([[0, 179.99], [0, -179.99]], 10)!;
    expect(r[18]).toBeGreaterThan(r[0]);
  });
});

describe('import', () => {
  it('reads a whole export ZIP', async () => {
    const zip = new ZipWriter(new BlobWriter());
    await zip.add('activities.csv', new TextReader([HEAD, ROW1, ROW2].join('\n')));
    await zip.add('activities/21.fit.gz', new Uint8ArrayReader(new Uint8Array(gzipSync(makeFit()))));
    await zip.add('media/photo.jpg', new BlobReader(new Blob(['x'])));
    const { activities } = await importFiles([new File([await zip.close()], 'export_1.zip')]);
    expect(activities.map((a) => a.id)).toEqual(['11', '12']);
    expect((await activities[0].loadTrack!()).points).toHaveLength(50);
    expect(activities[1].loadTrack).toBeNull();
  });
  it('reads loose files and counts bad ones', async () => {
    const r = await importFiles([new File([gpx], 'a.gpx'), new File(['junk'], 'b.fit')]);
    expect(r.activities).toHaveLength(1);
    expect(r.activities[0].type).toBe('Run');
    expect(r.unreadable).toBe(1);
  });
  it('rejects unrelated files', async () => {
    await expect(importFiles([new File(['x'], 'notes.txt')])).rejects.toThrow('empty');
  });
});
