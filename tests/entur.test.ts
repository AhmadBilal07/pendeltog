import { describe, expect, it } from 'vitest';
import { delayMinutes, trackChanged } from '../src/core/departure.ts';
import { EnturFormatError, parseDepartures } from '../src/data/entur.ts';

/** Ported from EnturParserTest.kt. A synthetic response shaped after the published Entur schema (not a captured live payload). */
const enturSample = `
{"data":{"stopPlace":{"id":"NSR:StopPlace:11","name":"Drammen stasjon","estimatedCalls":[
  {"aimedDepartureTime":"2026-12-08T09:22:00+01:00","expectedDepartureTime":"2026-12-08T09:26:00+01:00",
   "realtime":true,"cancellation":false,"predictionInaccurate":false,"forBoarding":true,"date":"2026-12-08",
   "quay":{"id":"NSR:Quay:1","publicCode":"4","name":"Drammen stasjon"},"scheduledQuay":{"id":"NSR:Quay:2","publicCode":"3","name":"Drammen stasjon"},
   "destinationDisplay":{"frontText":"Eidsvoll"},
   "situations":[{"id":"s1","summary":[{"value":"Innstilt","language":"no"},{"value":"Signal fault at Asker","language":"en"}],"description":[]}],
   "serviceJourney":{"id":"VYG:ServiceJourney:1","transportSubmode":"regionalRail","line":{"id":"VYG:Line:R11","publicCode":"RE11","name":"x","transportMode":"rail","transportSubmode":"regionalRail","operator":{"id":"o","name":"Vy"}}},
   "serviceJourneyEstimatedCalls":{"next":[
      {"forAlighting":true,"cancellation":false,"quay":{"id":"q","stopPlace":{"id":"NSR:StopPlace:Asker","parent":null}}},
      {"forAlighting":true,"cancellation":false,"quay":{"id":"q2","stopPlace":{"id":"NSR:StopPlace:59872","parent":null}}}]}},
  {"aimedDepartureTime":"2026-12-08T09:30:00+01:00","expectedDepartureTime":"2026-12-08T09:30:00+01:00",
   "realtime":false,"cancellation":false,"predictionInaccurate":false,"forBoarding":true,"date":"2026-12-08",
   "quay":{"id":"q","publicCode":"5","name":"Drammen stasjon"},"scheduledQuay":{"id":"q","publicCode":"5","name":"Drammen stasjon"},
   "destinationDisplay":{"frontText":"Kongsberg"},"situations":[],
   "serviceJourney":{"id":"VYG:ServiceJourney:2","transportSubmode":null,"line":{"id":"L","publicCode":"R12","name":"x","transportMode":"rail","transportSubmode":"localRail","operator":{"id":"o","name":"Vy"}}},
   "serviceJourneyEstimatedCalls":{"next":[{"forAlighting":true,"cancellation":false,"quay":{"id":"q","stopPlace":{"id":"NSR:StopPlace:Hokksund","parent":null}}}]}},
  {"aimedDepartureTime":"2026-12-08T09:40:00+01:00","expectedDepartureTime":"2026-12-08T09:40:00+01:00",
   "realtime":true,"cancellation":false,"predictionInaccurate":true,"forBoarding":true,"date":"2026-12-08",
   "quay":{"id":"bq","publicCode":"B","name":"Drammen stasjon bussterminal"},"scheduledQuay":{"id":"bq","publicCode":"B","name":"x"},
   "destinationDisplay":{"frontText":"Oslo S"},"situations":[],
   "serviceJourney":{"id":"BUS:1","transportSubmode":"railReplacementBus","line":{"id":"L","publicCode":"","name":"Buss for tog","transportMode":"bus","transportSubmode":"railReplacementBus","operator":null}},
   "serviceJourneyEstimatedCalls":{"next":[{"forAlighting":true,"cancellation":false,"quay":{"id":"q","stopPlace":{"id":"NSR:StopPlace:child","parent":{"id":"NSR:StopPlace:59872"}}}}]}},
  {"aimedDepartureTime":"2026-12-08T09:45:00+01:00","expectedDepartureTime":"2026-12-08T09:45:00+01:00",
   "realtime":true,"cancellation":false,"predictionInaccurate":false,"forBoarding":true,"date":"2026-12-08",
   "quay":{"id":"q","publicCode":"6","name":"x"},"scheduledQuay":{"id":"q","publicCode":"6","name":"x"},
   "destinationDisplay":{"frontText":"Eidsvoll"},"situations":[],
   "serviceJourney":{"id":"VYG:ServiceJourney:3","transportSubmode":"regionalRail","line":{"id":"L","publicCode":"R13","name":"x","transportMode":"rail","transportSubmode":"regionalRail","operator":{"id":"o","name":"Vy"}}},
   "serviceJourneyEstimatedCalls":{"next":[{"forAlighting":true,"cancellation":true,"quay":{"id":"q","stopPlace":{"id":"NSR:StopPlace:59872","parent":null}}}]}},
  {"aimedDepartureTime":"2026-12-08T09:47:00+01:00","expectedDepartureTime":"2026-12-08T09:47:00+01:00",
   "realtime":true,"cancellation":false,"predictionInaccurate":false,"forBoarding":true,"date":"2026-12-08",
   "quay":{"id":"q","publicCode":"6","name":"x"},"scheduledQuay":{"id":"q","publicCode":"6","name":"x"},
   "destinationDisplay":{"frontText":"Oslo lufthavn"},"situations":[],
   "serviceJourney":{"id":"FLT:1","transportSubmode":"airportLinkRail","line":{"id":"L","publicCode":"FLY1","name":"x","transportMode":"rail","transportSubmode":"airportLinkRail","operator":{"id":"f","name":"Flytoget"}}},
   "serviceJourneyEstimatedCalls":{"next":[{"forAlighting":true,"cancellation":false,"quay":{"id":"q","stopPlace":{"id":"NSR:StopPlace:59872","parent":null}}}]}},
  {"aimedDepartureTime":"2026-12-08T09:50:00+01:00","expectedDepartureTime":"2026-12-08T09:50:00+01:00",
   "realtime":true,"cancellation":false,"predictionInaccurate":false,"forBoarding":true,"date":"2026-12-08",
   "quay":{"id":"q","publicCode":"1","name":"x"},"scheduledQuay":{"id":"q","publicCode":"1","name":"x"},
   "destinationDisplay":{"frontText":"Konnerud"},"situations":[],
   "serviceJourney":{"id":"CITY:1","transportSubmode":"localBus","line":{"id":"L","publicCode":"101","name":"x","transportMode":"bus","transportSubmode":"localBus","operator":null}},
   "serviceJourneyEstimatedCalls":{"next":[]}}
]}}}`;

const OSLO_S = new Set(['NSR:StopPlace:59872']);

describe('Entur parsing', () => {
  it('parses a departures response', () => {
    const r = parseDepartures(JSON.parse(enturSample), OSLO_S);
    expect(r.stopPlaceName).toBe('Drammen stasjon');
    expect(r.departures).toHaveLength(3); // R12 to Kongsberg, Flytoget (own ticket) and the city bus are dropped
    expect(r.ignored).toBe(3);
    const [re11, bus, r13] = r.departures;
    expect(re11!.line).toBe('RE11');
    expect(delayMinutes(re11!)).toBe(4);
    expect(re11!.track).toBe('4');
    expect(trackChanged(re11!)).toBe(true);
    expect(re11!.notices).toEqual(['Signal fault at Asker']);
    expect(re11!.length).toBeNull();
    expect(bus!.replacementBus).toBe(true);
    expect(bus!.status).toBe('REPLACEMENT_BUS');
    expect(bus!.line).toBe('Bus');
    expect(bus!.boardingLocation).toBe('Drammen stasjon bussterminal, stop B');
    expect(r13!.cancelled).toBe(true); // does not stop at the destination today
    expect(r13!.notices).not.toHaveLength(0);
    expect(r.departures.some((d) => d.line.startsWith('FLY'))).toBe(false);
  });

  it('GraphQL errors surface', () => {
    expect(() => parseDepartures({ errors: [{ message: 'Bad' }] }, new Set())).toThrow(EnturFormatError);
    expect(() => parseDepartures({ errors: [{ message: 'Bad' }] }, new Set())).toThrow('Bad');
  });

  it('scheduled-only from Entur', () => {
    const json = enturSample.replace(
      '"realtime":true,"cancellation":false,"predictionInaccurate":false,"forBoarding":true',
      '"realtime":false,"cancellation":false,"predictionInaccurate":false,"forBoarding":true',
    );
    const d = parseDepartures(JSON.parse(json), OSLO_S).departures[0]!;
    expect(d.expected).toBeNull();
    expect(d.status).toBe('SCHEDULED_ONLY');
  });
});

describe('station tracks', () => {
  it('lists the public codes in natural order, without quays that have none', async () => {
    const { parseTracks } = await import('../src/data/entur.ts');
    const root = { data: { stopPlace: { quays: [
      { publicCode: '6' }, { publicCode: '10' }, { publicCode: '2' }, { publicCode: null }, { publicCode: ' 2 ' }, {},
    ] } } };
    expect(parseTracks(root)).toEqual(['2', '6', '10']);
    expect(parseTracks({ data: { stopPlace: null } })).toEqual([]);
  });
});

describe('trains list and nearby list', () => {
  const call = (id: string, time: string, mode: string, submode: string) => ({
    aimedDepartureTime: time, expectedDepartureTime: time, realtime: true, cancellation: false, predictionInaccurate: false,
    forBoarding: true, date: '2026-12-08', quay: { id: 'q', publicCode: '1', name: 'x' }, scheduledQuay: { id: 'q', publicCode: '1', name: 'x' },
    destinationDisplay: { frontText: 'Drammen' }, situations: [],
    serviceJourney: { id, transportSubmode: submode, line: { id: 'L', publicCode: 'R13', name: 'x', transportMode: mode, transportSubmode: submode, operator: null } },
    serviceJourneyEstimatedCalls: { next: [{ forAlighting: true, cancellation: false, quay: { id: 'q', stopPlace: { id: 'NSR:StopPlace:59952', parent: null } } }] },
  });
  it('keeps a train found in both lists once, and takes rail replacement buses from the nearby list', () => {
    const train = call('T1', '2026-12-08T09:00:00+01:00', 'rail', 'regionalRail');
    const later = call('T2', '2026-12-08T09:30:00+01:00', 'rail', 'regionalRail');
    const bus = call('B1', '2026-12-08T09:10:00+01:00', 'bus', 'railReplacementBus');
    const cityBus = call('B2', '2026-12-08T09:05:00+01:00', 'bus', 'localBus');
    const root = { data: { stopPlace: { id: 'NSR:StopPlace:58404', name: 'Nationaltheatret', estimatedCalls: [train, later], nearby: [cityBus, train, bus] } } };
    const r = parseDepartures(root, new Set(['NSR:StopPlace:59952']));
    expect(r.departures.map((d) => d.id.split('|')[0]).sort()).toEqual(['B1', 'T1', 'T2']);
  });
});
