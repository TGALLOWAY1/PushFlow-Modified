#!/usr/bin/env python3
"""Independent audit of saved performance files. Requires only Python 3.10+."""
import argparse
import json
import math
import re
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from hashlib import sha256
from pathlib import Path
from typing import NamedTuple

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / 'public/performances'
RESULTS = ROOT / 'results/performances'
PRESETS = ('Simple', 'Hybrid', 'Expressive')


def check(condition, context):
    if not condition:
        raise ValueError(context)


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def save(path, value):
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


class Note(NamedTuple):
    voice: str
    tick: int
    duration: int
    pitch: int
    velocity: int
    channel: int


@dataclass
class SMF:
    ppq: int
    format: int
    names: list = field(default_factory=list)
    notes: list = field(default_factory=list)
    markers: list = field(default_factory=list)
    tempos: list = field(default_factory=list)
    meters: list = field(default_factory=list)
    texts: list = field(default_factory=list)
    programs: list = field(default_factory=list)
    keys: list = field(default_factory=list)
    end: int = 0


class Reader:
    """A separate SMF reader so encoder and importer cannot share a parsing bug."""
    def __init__(self, data):
        self.data = data
        self.pos = 0

    def take(self, n):
        start = self.pos
        self.pos += n
        check(self.pos <= len(self.data), 'Truncated MIDI')
        return self.data[start:self.pos]

    def integer(self, n=1):
        return int.from_bytes(self.take(n), 'big')

    def variable(self):
        value = 0
        for _ in range(4):
            byte = self.integer()
            value = (value << 7) | (byte & 127)
            if byte < 128:
                return value
        raise ValueError('Invalid MIDI variable-length quantity')

    def track(self, midi):
        tick, status, name = 0, None, ''
        active = {}
        while True:
            tick += self.variable()
            if self.data[self.pos] & 128:
                status = self.integer()
            check(status is not None, 'Missing running status')
            if status == 255:
                status = None
                kind, data = self.integer(), self.take(self.variable())
                if kind == 3:
                    name = data.decode()
                elif kind == 1:
                    midi.texts.append(data.decode())
                elif kind == 6:
                    midi.markers.append((tick, data.decode()))
                elif kind == 0x51:
                    check(len(data) == 3, 'Malformed tempo')
                    midi.tempos.append((tick, int.from_bytes(data, 'big')))
                elif kind == 0x58:
                    check(len(data) == 4, 'Malformed meter')
                    midi.meters.append((tick, data[0], 2 ** data[1]))
                elif kind == 0x59:
                    check(len(data) == 2, 'Malformed key signature')
                    midi.keys.append((tick, int.from_bytes(data[:1], 'big', signed=True), data[1]))
                elif kind == 0x2F:
                    check(not data and self.pos == len(self.data), 'Malformed track end')
                    check(not active, f'Hanging notes in {name} {active}')
                    midi.names.append(name)
                    midi.end = max(midi.end, tick)
                    return
                continue
            # This suite has no hardware controller mappings. Unexpected CC,
            # pitch bends or SysEx cannot be silently discarded by the audit.
            op, channel = status >> 4, status & 15
            check(op in (8, 9, 12), f'Unexpected MIDI status {status:#x}')
            if op == 12:
                program = self.integer()
                check(program < 128, 'Invalid program')
                midi.programs.append((name, tick, channel, program))
                continue
            pitch, velocity = self.integer(), self.integer()
            check(max(pitch, velocity) < 128 and name, 'Invalid note or unnamed track')
            key = channel, pitch
            if op == 9 and velocity:
                check(key not in active, f'Ambiguous overlapping retrigger in {name} at {tick} {key}')
                active[key] = tick, velocity
            else:
                check(key in active, f'Unpaired release in {name} at {tick} {key}')
                start, strength = active.pop(key)
                check(tick > start, f'Non-positive duration in {name} at {tick}')
                midi.notes.append(Note(name, start, tick-start, pitch, strength, channel))


def parse(path):
    try:
        src = Reader(path.read_bytes())
        check(src.take(4) == b'MThd' and src.integer(4) == 6, 'Malformed MIDI header')
        fmt, count, ppq = src.integer(2), src.integer(2), src.integer(2)
        check(0 < ppq < 32768 and (fmt == 1 or fmt == 0 and count == 1), 'Invalid SMF type/timebase')
        midi = SMF(ppq, fmt)
        for _ in range(count):
            check(src.take(4) == b'MTrk', 'Missing MIDI track')
            Reader(src.take(src.integer(4))).track(midi)
        check(src.pos == len(src.data), 'Extra bytes after last track')
        midi.notes.sort(key=lambda n: n.tick)
        return midi
    except (ValueError, IndexError) as exc:
        raise ValueError(f'{path} {exc}') from exc


def equal_notes(expected, actual, context):
    a, b = Counter(expected), Counter(actual)
    if a != b:
        raise ValueError(f'{context} missing {(a-b).most_common(3)}, extra {(b-a).most_common(3)}')


def source(manifest):
    ident = manifest['id']
    check(manifest == read(SOURCES / f'{ident}.json'), 'Catalog differs from manifest')
    path = SOURCES / f'{ident}.mid'
    midi = parse(path)
    bars, bpm, beat = manifest['bars'], manifest['bpm'], midi.ppq
    bar = beat * 4
    check(midi.format == 1 and beat == 960 and 64 <= bars <= 96 and 138 <= bpm <= 150,
          'Unexpected format, timebase, length or tempo')
    check(midi.tempos == [(0, round(60000000 / bpm))] and midi.meters == [(0, 4, 4)],
          'Incorrect tempo or meter')
    check(midi.end == bars * bar, 'File does not cover entire arrangement')
    sections = manifest['sections']
    check([s['start'] for s in sections] + [bars] == [0] + [s['end'] for s in sections]
          and all(s['end'] > s['start'] for s in sections), 'Section gap or overlap')
    check(midi.markers == [(s['start'] * bar, s['name']) for s in sections], 'Wrong section markers')
    voices = {v['name']: v for v in manifest['voices']}
    roles = {v['id']: v['role'] for v in voices.values()}
    check(len(roles) == len(voices) == len(manifest['voices'])
          and set(voices) == {n.voice for n in midi.notes}
          and all(midi.names.count(name) == 1 for name in voices), 'Missing or duplicate voice')
    check(len({v['patchId'] for v in voices.values()}) == len(voices) and
          sorted(midi.programs) == sorted((v['name'], 0, v['channel'], v['program'])
                                          for v in voices.values() if 'program' in v), 'Patch mismatch')
    check(all(n.channel == voices[n.voice]['channel'] and n.tick+n.duration <= midi.end
              and n.pitch == voices[n.voice].get('pitch', n.pitch) for n in midi.notes),
          'Track routing or end time disagrees with manifest')
    midi.notes = [n._replace(voice=voices[n.voice]['id']) for n in midi.notes]
    tonic, mode = manifest['key'].split()
    root = dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)[tonic[0]] + tonic.count('#') - tonic.count('b')
    pitched = {v['id'] for v in voices.values() if v['kind'] == 'patch'}
    check(mode == 'minor' and all((n.pitch-root) % 12 in (0, 2, 3, 5, 7, 8, 10)
                                  for n in midi.notes if n.voice in pitched), 'Outside natural minor')
    check(len(midi.keys) == 1 and midi.keys[0][::2] == (0, 1)
          and (9 + 7*midi.keys[0][1]) % 12 == root % 12, 'Unexpected minor key signature')
    by_role = defaultdict(list)
    for n in midi.notes:
        by_role[roles[n.voice]].append(n)
    check(all(by_role[r] for r in ('kick', 'snare', 'sub', 'bass', 'fx'))
          and {v['family'] for v in voices.values()} == {'bass','drums','melodic','fx','cymbals'},
          'Required parts missing')
    core = set(manifest['grooveBars'])
    check(len(core) >= 16 and len(core) == len(manifest['grooveBars']), 'Insufficient distinct groove bars')
    for role, offset in (('kick', 0), ('snare', 2 * beat)):
        missing = core - {(n.tick-offset)//bar for n in by_role[role] if (n.tick-offset) % bar == 0}
        check(not missing, f'{role} missing at required beats in bars {missing}')
    check(manifest['motifs'] and manifest['entrances'] and manifest['variations'], 'Missing landmarks')
    for m in manifest['motifs']:
        length = m['end'] - m['start']
        check(length in (2, 4, 8) and m['repeat'] >= m['end'] and m['repeat']+length <= bars,
              'Invalid motif range')

        def motif(first):
            return Counter(n._replace(tick=n.tick-first*bar) for n in midi.notes
                           if n.voice == m['voice'] and first <= n.tick//bar < first+length)
        original = motif(m['start'])
        check(original and original == motif(m['repeat']), f'No exact repetition of {m["name"]}')
    for e in manifest['entrances']:
        first_tick = min(n.tick for n in midi.notes if n.voice == e['voice'])
        check(first_tick // bar == e['bar'], f'Wrong entrance {e}')
    for f in manifest['features']:
        check(any(s['start'] <= f['start'] < f['end'] <= s['end'] for s in sections)
              and any(n.voice == f['voice'] and f['start'] <= n.tick//bar < f['end'] for n in midi.notes),
              'Missing featured phrase')
    # Rhythm fingerprints ignore key, tempo, track naming, velocity and sound design.
    # Compare corresponding passages of equal duration in all songs.
    def drop(name):
        start = next(s['start'] for s in sections if s['name'] == name)
        return sorted((roles[n.voice], n.tick-start*bar) for n in midi.notes
                      if start <= n.tick//bar < start+8 and roles[n.voice] in ('kick', 'snare', 'bass', 'sub'))
    first, second = drop('Drop A'), drop('Drop B')
    changes = sum((Counter(first)-Counter(second)).values()) + sum((Counter(second)-Counter(first)).values())
    check(changes > 0, 'No kick, snare, sub or bass variation between drops')
    return midi, dict(id=ident, sha256=sha256(path.read_bytes()).hexdigest(), sourceEvents=len(midi.notes),
                      bars=bars, bpm=bpm, sections=len(sections), anchors=len(core)*2, voices=len(voices),
                      motifs=len(manifest['motifs']), entrances=len(manifest['entrances']),
                      features=len(manifest['features']), changedDropOnsets=changes,
                      rhythm=sha256(repr(first).encode()).hexdigest()[:16])


def landmarks(catalog, sources):
    """Check the ten scored challenges against decoded notes, independently of motif hints."""
    def passage(ident, section, role):
        m = catalog[ident]
        start, end = next((s['start'], s['end']) for s in m['sections'] if s['name'] == section)
        voices = {v['id'] for v in m['voices'] if v['role'] == role}
        return [n._replace(tick=n.tick-start*3840) for n in sources[ident].notes
                if n.voice in voices and start <= n.tick//3840 < end]

    check(sum(n.tick < 7680 for n in passage('low-lantern', 'Drop A', 'kick')) == 3,
          'Sparse two-bar kick pattern')
    calls = [n.voice for n in passage('ratchet', 'Drop A', 'bass') if n.tick < 7680]
    check(calls == ['bass-a']*3 + ['bass-b']*5 + ['bass-a']*2, 'Bass call and response')
    chords = Counter(n.tick for n in passage('glass-tide', 'Drop A', 'chord'))
    check(max(chords.values()) >= 3 and passage('glass-tide', 'Drop A', 'lead'), 'Chord and melody')
    check(any(n.velocity < 50 for n in passage('stone-skips', 'Drop A', 'snare')), 'Ghost snares')
    bass = passage('arc-weld', 'Drop A', 'bass')
    check(bass[0].tick == 0 and bass[0].duration >= 12*240
          and sum(n.voice != bass[0].voice and n.tick < bass[0].duration for n in bass) >= 3,
          'Overlapping held bass and independent stabs')
    offbeat = passage('slip-current', 'Drop A', 'bass')
    check(sum(n.tick % 960 != 0 for n in offbeat) > len(offbeat)/2, 'Syncopation')
    check(len({n.voice for n in passage('cut-vowels', 'Drop A', 'chop')}) >= 3, 'Vocal syllables')
    night = sources['night-bloom']
    check(sum(n.tick < 8*3840 for n in night.notes) < sum(32*3840 <= n.tick < 40*3840 for n in night.notes),
          'Atmospheric entrance')
    check(any(n.voice == 'bass-c' for n in passage('fault-lines', 'Drop B', 'bass'))
          and not any(n.voice == 'bass-c' for n in passage('fault-lines', 'Drop A', 'bass')), 'Third bass voice')
    relay = passage('relay', 'Drop A', 'lead')
    check({n.tick//3840 for n in relay} >= set(range(4, 12)), 'Relay solo missing bars')


def exported(root, source_midi, version, pages):
    """Reparse all MIDI once. File set equality prevents accidental stale clips."""
    files = {}
    banks = {p['bank']:p for p in pages}
    for path in root.rglob('*.mid'):
        clip = parse(path)
        check((clip.ppq, clip.tempos, clip.meters) ==
              (source_midi.ppq, source_midi.tempos, source_midi.meters), f'Timebase mismatch {path}')
        check(any(version in text for text in clip.texts), f'Wrong build version {path}')
        bank = banks.get(path.relative_to(root).parts[0])
        markers = [(0, bank['name'])] if bank else source_midi.markers
        length = (bank['end']-bank['start'])*source_midi.ppq*4 if bank else source_midi.end
        tail = max((n.tick+n.duration for n in clip.notes), default=0)
        check(clip.markers == markers and clip.end == max(length,tail), f'Section markers or length {path}')
        files[path.relative_to(root).as_posix()] = clip.notes
    return files


def drum_pad(note):
    """Return (row, column) from the four 4x4 Drum Rack note ranges."""
    for first, row, col in [(36, 0, 0), (52, 4, 0), (68, 0, 4), (84, 4, 4)]:
        if first <= note < first + 16:
            return row + (note - first) // 4, col + (note - first) % 4
    raise ValueError(f'Off-grid note {note}')


def check_bundle(root, page, version):
    mapping = read(root / 'mapping.json')
    check(mapping['version'] == version and mapping['bank'] == page['bank']
          and mapping['revision'] == page['version']
          and all(mapping[k] == page[k] for k in ('pads', 'cues', 'macros')), f'Stale mapping in {root}')
    svg = ET.parse(root / 'guide.svg').getroot()
    check(version in ''.join(svg.itertext()), f'Stale guide in {root}')
    cells = [el for el in svg.iter() if 'transform' in el.attrib]
    check(len(cells) == 64 and sum('data-key' in c.attrib for c in cells) == len(page['pads']),
          'Wrong number of guide pads')
    for p in page['pads']:
        row, col = drum_pad(p['note'])
        node = cells[(7-row)*8+col]
        labels = {child.text for child in node if child.tag.endswith('}text')}
        check(node.get('data-key') == p['key'] and node.get('data-finger') == p['finger']
              and node.get('data-note') == str(p['note']) and {p['finger'], str(p['note'])} <= labels
              and p['name'] in ''.join(node.itertext()), f'Guide differs from mapping {p}')


def placements(page, incoming, settings, locks, source_midi):
    """Independently recompute centroid travel and relocation from the same actions."""
    live = sorted((a for a in page['actions'] if a['role'] != 'backing'), key=lambda a: a['tick'])
    moments = []
    for a in live:
        if not moments or (a['tick']-moments[-1][0]['tick'])*source_midi.tempos[0][1] > 25000*source_midi.ppq:
            moments.append([])
        moments[-1].append(a)
    check(all(len(group) <= settings['simultaneous'] for group in moments), 'Simultaneous strike budget')
    incoming_pads, incoming_hands = incoming
    for layout, metric in [('baselinePads', 'baseline'), ('pads', 'metrics')]:
        pads = {p['key']: p for p in page[layout]}
        m = page[metric]
        check(set(pads) == {a['key'] for a in live}, 'Different actions for layout')
        check(len(pads) == len(page[layout]) == len({p['note'] for p in pads.values()})
              == m['active'] <= min(64, settings['budget']), 'Pad capacity or duplicate assignment')
        for k, p in pads.items():
            check(36 <= p['note'] <= 99 and re.fullmatch('[LR][1-5]', p['finger']), 'Bad physical assignment')
            check(k not in locks or locks[k] == p['note'], 'Moved locked pad')
        moves = sum(k in incoming_pads and p['note'] != incoming_pads[k]['note'] for k,p in pads.items())
        # A separate roll launch is not the backbeat anchor when both are playable.
        direct = {p['voice'] for p in pads.values() if p['role'] == 'pad'}
        anchors = sum(k in incoming_pads and p['note'] != incoming_pads[k]['note']
                      for k,p in pads.items() if p['voice'] in ('kick', 'snare')
                      and (p['role'] == 'pad' or p['voice'] not in direct))
        check((moves, anchors) == (m['relocations'], m['anchorRelocations']), f'Wrong relocation count in {layout}')
        hands = incoming_hands.copy()
        travel = Counter()
        for group in moments:
            for hand in 'LR':
                cells = [drum_pad(pads[a['key']]['note']) for a in group if pads[a['key']]['finger'][0] == hand]
                if cells:
                    center = (sum(col for _,col in cells)/len(cells), sum(row for row,_ in cells)/len(cells))
                    travel[hand] += math.dist(center, hands.get(hand, center))
                    hands[hand] = center
        for hand, label in [('L', 'left'), ('R', 'right')]:
            check(abs(travel[hand] - m[label]) <= .005001, f'{layout} {label} travel {travel[hand]} vs {m[label]}')
    for a in live:
        p = pads[a['key']]
        check((p['voice'], p['note'], p['finger']) == (a['voice'], a['pad'], a['finger']), 'Routing mismatch')
    return pads, {hand: hands[hand] for hand in travel}


def routing(page, start, end, settings):
    # Replay transport changes before same-tick strikes, including bars in
    # which the backing clip supplements a partly live voice.
    cues = page['cues']
    check([c['tick'] for c in cues if c['type']=='bank'] == [start], 'Missing bank switch')
    check(sum(c['type']=='route' for c in cues) <= settings['switches'], 'Switch budget exceeded')
    backing = set()
    instrument = None
    for event in sorted(cues + page['actions'], key=lambda x: x['tick']):
        check(start <= event['tick'] <= end, 'Control outside its section')
        voice = event.get('voice')
        kind = event.get('type')
        if kind == 'launch':
            check(voice not in backing, 'Double backing launch')
            backing.add(voice)
        elif kind == 'stop':
            check(voice in backing, 'Unexpected backing stop')
            backing.remove(voice)
        elif kind == 'route':
            instrument = voice
        elif kind == 'macro':
            check(voice == instrument and any(m['voice'] == voice and
                  m['tick'] <= event['tick'] < event['tick']+event['duration'] <= m['endTick']
                  for m in page['macros']), 'Macro outside instrument assignment')
        elif kind is None:
            if event['role'] == 'backing':
                check(voice in backing, f'Unlaunched backing {voice}')
            else:
                check(instrument == (voice if event['role']=='instrument' else None), 'Wrong live route')
    check(not backing and instrument is None, 'Missing end-of-section reset')


def handoffs(manifest, actions, cues, bar):
    drums = {v['id'] for v in manifest['voices'] if v['role'] in ('kick', 'snare')}
    complete = 0
    for f in manifest['features']:
        start, end, lead = f['start']*bar, f['end']*bar, f['voice']
        inside = [a for a in actions if start <= a['tick'] < end]
        check(any(a['voice'] == lead for a in inside)
              and all(a['role'] == ('instrument' if a['voice'] == lead else 'backing') for a in inside),
              f'Wrong roles during feature {f}')
        check(('route', start, lead) in cues and ('route', end, None) in cues, f'Missing route change {f}')
        during = {a['voice'] for a in inside} & drums
        for voice in during:
            for tick, kind, region in [(start, 'launch', range(start-bar, start)), (end, 'stop', range(end, end+bar))]:
                if any(a['tick'] in region and a['role'] != 'backing' and a['voice'] == voice for a in actions):
                    check((kind, tick, voice) in cues, f'Wrong drum cue {kind} for {voice} at {tick}')
        if during == drums:
            for region in [range(start-bar, start), range(end, end+bar)]:
                check(any(a['tick'] in region and a['role'] != 'backing' and a['voice'] in drums for a in actions),
                      f'Drums do not hand off cleanly {f}')
            complete += 1
    return complete


def metrics(pages, key):
    out = {k: round(sum(p[key][k] for p in pages), 3) for k in ('left', 'right', 'cost', 'relocations', 'anchorRelocations')}
    out.update({k: sum(len(p[key][k]) for p in pages) for k in ('difficult', 'conflicts')})
    out['indexMiddle'] = 0
    for page in pages:
        pads = page['baselinePads' if key == 'baseline' else 'pads']
        favored = {p['key'] for p in pads if p['finger'][1] in '23'}
        out['indexMiddle'] += sum(a.get('key') in favored for a in page['actions'])
    return out


def comparison(rows):
    # Lower is better for these metrics. Keep the individual regressions so
    # that a favorable aggregate cannot conceal an awkward passage.
    summary = {}
    for key in ('cost', 'travel', 'left', 'right', 'difficult', 'conflicts', 'relocations', 'anchorRelocations'):
        def number(m):
            if key == 'travel':
                return round(m['left']+m['right'], 2)
            return len(m[key]) if isinstance(m[key], list) else m[key]
        changes = [(label, number(before), number(after)) for label, before, after in rows]
        summary[key] = dict(wins=sum(b > a for _, b, a in changes), ties=sum(b == a for _, b, a in changes),
                            regressions=[dict(name=n, before=b, after=a) for n,b,a in changes if b < a])
    return summary


def validate_case(manifest, preset, midi):
    ident = manifest['id']
    root = RESULTS / ident / preset
    plan = read(root / 'plan.json')
    pages, project, version = plan['pages'], plan['project'], plan['version']
    song, settings = project['song'], project['settings']
    bar = midi.ppq * 4
    check(version and settings['preset'] == preset and song['id'] == ident, 'Wrong plan')
    check(song['sections'] == manifest['sections'] and song['barTicks'] == list(range(0, midi.end+1, bar))
          and len({p['bank'] for p in pages}) == len(manifest['sections']) == len(pages), 'Bank or map mismatch')
    sounds = {v['id']: v for v in manifest['voices']}
    check([n['id'] for n in song['notes']] == list(range(len(midi.notes))), 'Invalid source ID index')
    source_notes = {n['id']: Note(*(n[k] for k in Note._fields)) for n in song['notes']}
    span = {'Simple': 2*midi.ppq, 'Hybrid': midi.ppq, 'Expressive': None}[preset]
    by_interval = defaultdict(list)
    if span:
        for note in midi.notes:
            by_interval[(note.voice, note.tick//span*span)].append(note)
    equal_notes(midi.notes, source_notes.values(), 'Production import')
    files = exported(root, midi, version, pages)
    expected = defaultdict(list)
    triggers = {}
    actions = []
    controls = []
    ranges = []
    incoming = {}, {}
    for page, section in zip(pages, manifest['sections']):
        check(all(page[k] == section[k] for k in ('name', 'start', 'end')), 'Section mismatch')
        bank = page['bank']
        start, end = page['start'] * bar, page['end'] * bar
        check_bundle(root/bank, page, version)
        if preset == 'Hybrid' and page['name'] == 'Drop A':
            primary = RESULTS.parent/'guides'/f'{ident}.svg'
            check(primary.read_bytes() == (root/bank/'guide.svg').read_bytes(), 'Primary guide stale')
        edits = project['edits'].get(str(page['start']), {})
        incoming = placements(page, incoming, settings, edits.get('locks', {}), midi)
        routing(page, start, end, settings)
        controls.extend(page['cues'])
        expected[f'{bank}/performance.mid'] = []
        expected[f'{bank}/backing.mid'] = []
        for a in page['actions']:
            actions.append(a)
            notes = [source_notes[i] for i in a['sources']]
            role, voice, tick = a['role'], a['voice'], a['tick']
            check(role in ('pad', 'instrument', 'phrase', 'backing') and notes and a['reason'],
                  f'Missing, omitted or unexplained event {a}')
            check(all(start <= n.tick < end and voice == n.voice for n in notes), 'Cross-voice or section grouping')
            check(a['velocity'] == notes[0].velocity, f'Trigger velocity lost {a}')
            dest = notes[0]
            if role == 'phrase':
                check(not a['held'] and a['duration'] == span, 'Incorrect clip gate or hold')
                equal_notes(by_interval[(voice, tick)], notes, f'Wrong slice boundary or contents at {tick}')
            else:
                check(len(notes) == 1 and (tick, a['duration']) == (dest.tick, dest.duration),
                      f'Lost note timing or duration {a}')
            check(a['held'] == (role == 'instrument' or role == 'pad' and sounds[voice]['kind'] == 'patch'),
                  'Trigger and note hold semantics differ')
            if role == 'instrument':
                check(incoming[0][a['key']]['pitch'] == dest.pitch, 'Wrong playable note')
            if role != 'backing':
                ranges.append((tick, tick + (a['duration'] if a['held'] else 1), a['finger']))
            if role in ('pad', 'phrase'):
                dest = dest._replace(tick=tick, pitch=a['pad'], duration=a['duration'])
                check(dest not in triggers, 'Ambiguous trigger')
                triggers[dest] = [n._replace(tick=n.tick-tick) for n in notes]
            stream = 'backing.mid' if role == 'backing' else 'performance.mid'
            track = f'tracks/{voice}.mid'
            expected['reference.mid'].append(dest)
            for name in (stream, track):
                expected[name].append(dest)
                expected[f'{bank}/{name}'].append(dest._replace(tick=dest.tick-start))
        for macro in page['macros']:
            check(macro['min'] <= macro['start'] <= macro['max'] and macro['reset'] in ('reset', 'hold')
                  and macro['parameter'] and start <= macro['tick'] < macro['endTick'] <= end,
                  'Invalid macro assignment')
    check(Counter(i for a in actions for i in a['sources']) == Counter(source_notes.keys()),
          'Source events must be owned exactly once')
    check(set(files) == set(expected), f'Unexpected or missing clips {set(files) ^ set(expected)}')
    for name, notes in expected.items():
        equal_notes(notes, files[name], name)
    combined = files['performance.mid'] + files['backing.mid']
    equal_notes(files['reference.mid'], combined, 'Full reference')
    # Drive expansion with the actual exported triggers. Instrument and backing
    # notes pass through. Each manual trigger routes to its time-specific clip.
    expanded = list(files['backing.mid'])
    for event in files['performance.mid']:
        if event in triggers:
            clip = triggers.pop(event)
            expanded.extend(n._replace(tick=event.tick+n.tick) for n in clip)
        else:
            expanded.append(event)
    check(not triggers, 'Unfired triggers')
    equal_notes(midi.notes, expanded, 'Reconstructed song')
    releases = Counter()
    peak = 0
    for start, end, finger in sorted(ranges):
        check(releases[finger] <= start, f'Finger {finger} still held at tick {start}')
        releases[finger] = end
        peak = max(peak, sum(tick > start for tick in releases.values()))
    check(peak <= settings['simultaneous'], 'Simultaneous demand exceeded during holds')
    macros = [c for c in controls if c['type'] == 'macro']
    for c in macros:
        check(c['hand'] in ('L', 'R') and c['duration'] > 0 and settings['macros'], 'Invalid macro cue')
        margin = 150000 * midi.ppq / midi.tempos[0][1]
        check(not any(f[0] == c['hand'] and start < c['tick']+c['duration']+margin and end > c['tick']-margin
                      for start, end, f in ranges), 'Occupied hand within 150 ms of macro')
    counts = Counter(a['role'] for a in actions)
    cues = {(c['type'], c['tick'], c.get('voice')) for c in controls}
    swaps = 0
    if preset != 'Simple':
        swaps = handoffs(manifest, actions, cues, bar)
    else:
        check(not counts['instrument'], 'Unexpected instrument switch in Simple')
    return dict(status='pass', id=ident, preset=preset, version=version, sourceEvents=len(midi.notes),
                reconstructed=len(expanded), gestures=len(ranges), backing=counts['backing'],
                phrases=counts['phrase'], bundledNotes=sum(len(a['sources']) for a in actions if a['role']=='phrase'),
                instrumentNotes=counts['instrument'], sections=len(pages), handoffs=swaps, macroCues=len(macros),
                filesChecked=len(files), peakDemand=peak, maxPads=max(len(p['pads']) for p in pages),
                issues=sum(len(p['issues']) for p in pages), baseline=metrics(pages,'baseline'),
                optimized=metrics(pages,'metrics'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sources-only', action='store_true', help='Only validate the saved songs')
    args = parser.parse_args()
    manifest_list = read(SOURCES/'catalog.json')
    catalog = {m['id']: m for m in manifest_list}
    check(len(catalog) == len(manifest_list) >= 10, 'Duplicate or missing songs')
    songs, sources = [], {}
    for ident, manifest in catalog.items():
        print(f'Checking {ident}', flush=True)
        sources[ident], stats = source(manifest)
        songs.append(stats)
    check(len({s['rhythm'] for s in songs}) == len(songs), 'Duplicate eight-bar drop rhythm')
    check(sum(any(s['start'] < f['start'] < f['end'] < s['end']
                  for s in m['sections'] for f in m['features']) for m in manifest_list) >= 3,
          'Need three distinct songs with interior features')
    landmarks(catalog, sources)
    print(f'Validated {len(songs)} sources and their musical landmarks')
    if args.sources_only:
        return
    check(RESULTS.is_dir(), 'Build the performance packages before running the full audit')
    cases, failures = [], []
    for ident, manifest in catalog.items():
        for preset in PRESETS:
            try:
                case = validate_case(manifest, preset, sources[ident])
                print(f"{ident} {preset} {case['gestures']} gestures, {case['filesChecked']} clips")
            except (KeyError, ValueError, OSError, StopIteration, ET.ParseError) as exc:
                case = dict(status='fail', id=ident, preset=preset, error=repr(exc))
                print(f'{ident} {preset} {exc!r}')
                failures.append(case)
            cases.append(case)
            root = RESULTS/ident/preset
            if root.is_dir():
                save(root/'validation.json', case)
    audit = dict(status='fail', songs=songs, cases=cases, timingToleranceTicks=0,
                 method='Independent SMF reader in scripts/validate-performances.py',
                 checks=['SMF headers, exact tempo, meter, markers, note pairs, tails and patch identities',
                         'Minor scales, groove anchors, motifs, layer entrances and ten scored landmarks',
                         'Distinct drop rhythms independent of transposition and tempo',
                         'One owner per source event and lossless note reconstruction from exported clips',
                         'All track and bank files, guide positions, mapping revisions and build IDs',
                         'Pad budgets, holds, finger collisions, route changes and macro clearance',
                         'Matched baseline actions, independently recomputed travel and anchor movement'])
    save(RESULTS/'validation.json', audit)
    check(not failures, f'{len(failures)} cases failed validation')
    for ident in catalog:
        gestures = [c['gestures'] for c in cases if c['id'] == ident]
        check(gestures[0] < gestures[1] < gestures[2], f'Investigate {ident} gesture counts {gestures}')
    totals = {key: sum(c[key] for c in cases) for key in ('filesChecked', 'sections', 'sourceEvents', 'gestures',
             'backing', 'phrases', 'bundledNotes', 'instrumentNotes', 'handoffs', 'macroCues', 'reconstructed', 'issues')}
    check(totals['handoffs'] >= 6 and totals['macroCues'] > 0 and totals['bundledNotes'] > totals['phrases'],
          'Missing handoffs, expression or real grouping')
    for metric in ('baseline', 'optimized'):
        totals[metric] = {k: round(sum(c[metric][k] for c in cases), 3) for k in cases[0][metric]}
    case_rows = [(f"{c['id']}/{c['preset']}", c['baseline'], c['optimized']) for c in cases]
    section_rows = [(f"{name}/{p['name']}", p['baseline'], p['metrics']) for name, _, _ in case_rows
                    for p in read(RESULTS/name/'plan.json')['pages']]
    audit.update(status='pass', totals=totals,
                 comparisons=dict(cases=comparison(case_rows), sections=comparison(section_rows)))
    save(RESULTS/'validation.json', audit)
    print(f'{len(cases)} cases passed', totals)


if __name__ == '__main__':
    main()
