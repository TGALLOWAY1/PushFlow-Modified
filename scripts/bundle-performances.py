"""Collect verified outputs without requiring thousands of tracked generated files."""
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
out = root / 'results'
scores = root / 'public/performances'
cases_dir = out / 'performances'


def read(file):
    return json.loads(file.read_text(encoding='utf8'))


def require(ok, message):
    if not ok:
        raise ValueError(message)


def bundle(name, entries):
    with ZipFile(out / name, 'w') as archive:
        for path, dest in sorted(entries, key=lambda item: str(item[1])):
            archive.writestr(ZipInfo(str(dest)), path.read_bytes(), compress_type=ZIP_DEFLATED)
    with ZipFile(out / name) as archive:
        require(archive.testzip() is None, 'Unreadable archive')
        require(len(archive.namelist()) == len(set(archive.namelist())) == len(entries), 'Duplicate entries')
        print(name, len(entries), 'verified files')


catalog = read(scores / 'catalog.json')
audit = read(cases_dir / 'validation.json')
require(audit['status'] == 'pass', 'Run npm run songs:build first')
audio = {record['id']: record for record in read(out / 'audio/audio.json')['results']}
browser = {(row['song'], row['preset']): row['version'] for row in read(out / 'screenshots/browser.json')}
presets = ['Simple', 'Hybrid', 'Expressive']
cases = {(c['id'], c['preset']): c for c in audit['cases']}
require(len(cases) == len(catalog)*3 == len(browser), 'Missing evaluations')
sources = [(scores / 'catalog.json', 'catalog.json')]
totals = audit['totals']
before, after = totals['baseline'], totals['optimized']
combined = lambda metric: metric['left'] + metric['right']
report = [
    '# PushFlow performance evaluation', '',
    'Open [PushFlow.html](PushFlow.html) in a desktop browser. Select a song to play the reference, '
    'practice with backing or build a new version. [Gallery screenshot](screenshots/gallery.png) · '
    '[Relay handoff](screenshots/relay-instrument.png) · [Independent audit](performances/validation.json)', '',
    '## Reconstructed performances', '',
    f"{len(cases)} passed arrangements, {totals['sections']} section banks and {totals['filesChecked']:,} "
    f"independently reopened exported MIDI files. All {totals['reconstructed']:,} source-event instances "
    f"across three presets reconstructed with zero tick tolerance. {totals['phrases']:,} manual clip "
    f"launches cover {totals['bundledNotes']:,} source notes. {totals['handoffs']} drum-to-instrument "
    f"handoffs and {totals['macroCues']} optional macro windows passed timing and hand checks.", '',
    'The first three number columns count required manual hits, clip launches and pitched notes. '
    'Automatic launches and optional macros are separate. The primary layouts show Hybrid Drop A.', '',
    '| Score | Simple | Hybrid | Expressive | Layout | Running app | Synth |',
    '| --- | ---: | ---: | ---: | --- | --- | --- |',
]
for song in catalog:
    ident = song['id']
    sources.extend((scores / (ident+suffix), ident+suffix) for suffix in ('.mid', '.json'))
    counts = []
    for preset in presets:
        case = cases[ident, preset]
        version = case['version']
        require(case['status'] == 'pass' and version == browser[ident, preset], f'UI mismatch {ident} {preset}')
        plan = read(cases_dir / ident / preset / 'plan.json')
        require(plan['version'] == version, 'Stale plan')
        counts.append(str(case['gestures']))
        if preset == 'Hybrid':
            require(version == audio[ident]['version'], 'Stale recording')
            require(version in (out / f'guides/{ident}.svg').read_text(), 'Stale guide')
            for folder in ['screenshots', 'guides']:
                require((out / folder / (ident+'.png')).read_bytes().startswith(b'\x89PNG'), 'Bad image')
    report.append(f"| {song['title']} | {' | '.join(counts)} | [SVG](guides/{ident}.svg) | "
                  f"[View](screenshots/{ident}.png) | [WAV](audio/{ident}.wav) |")

report.extend([
    '', '## Placement comparison', '',
    'Each comparison holds the performed gestures, constraints and incoming hand state fixed. '
    'The baseline uses PushFlow’s Natural Pose seed with family preferences and greedy finger assignment. '
    'The optimized pass tries stable drum anchors, alternate placements and finger assignments. '
    'Distances sum the movement of each hand’s strike center in pad widths. '
    'The baseline uses the incoming optimized bank for each local comparison.', '',
    f"- Combined travel went from {combined(before):,.2f} to {combined(after):,.2f} pad widths "
    f"({100*(1-combined(after)/combined(before)):.1f}% lower). "
    f"Left {before['left']:,.2f} → {after['left']:,.2f}. Right {before['right']:,.2f} → {after['right']:,.2f}.",
    f"- Shared kick and snare relocations {before['anchorRelocations']} → {after['anchorRelocations']}. "
    f"All recurring key relocations {before['relocations']} → {after['relocations']}.",
    f"- Hard conflicts {before['conflicts']} → {after['conflicts']}. "
    f"Transition warnings {before['difficult']:,} → {after['difficult']:,}. "
    f"Index and middle finger actions {before['indexMiddle']:,} → {after['indexMiddle']:,} "
    f"of {totals['gestures']:,} gestures.", '',
    '| Lower is better | Improved | Tied | Increased |', '| --- | ---: | ---: | ---: |',
])
for level in ('cases', 'sections'):
    for metric in ('travel', 'cost', 'difficult', 'conflicts'):
        c = audit['comparisons'][level][metric]
        report.append(f"| {level.title()} · {metric} | {c['wins']} | {c['ties']} | {len(c['regressions'])} |")
report.extend([
    '', '### Cases worth rehearsing', '',
    '- Arc Weld Simple travels 72.13 → 77.00. The stable 51/L2 kick and 50/L3 snare put the rim on 49/L4. '
    'The snare and rim chord moves the hand farther than the diagonal baseline. Moving the rim to 54 shortens '
    'the path in each drop, but the alignment and row penalties slightly increase the objective.',
    '- Night Bloom Expressive adds 2.57 left-hand pad widths while saving 6.22 on the right and removing four '
    'modeled conflicts. The solution can trade a longer path on one hand for a better grip.',
    '- Slip Current Hybrid adds one quick kick retrigger in each of Build and Outro. The stable kick on '
    '51/L2 repeats after about 104 ms. Slow these sections down first. The table below includes every case. '
    'For every local regression, see comparisons.sections in the independent audit.',
    '- The largest remaining workload is Stone Skips Expressive. The quick repetitions in the snare and '
    'percussion parts are a reason to try Hybrid first. This is a rehearsal recommendation. '
    'The model cannot determine human comfort or artistic quality.', '',
    '## All 30 cases', '',
    'For individual times and reasons, see the selected section in the gallery or the metrics in the matching '
    'plan.json inside the results ZIP. The cost function and assumptions are in the ergonomics notes.', '',
    '| Score | Preset | Peak pads | Clips | Left travel | Right travel | Warnings | Conflicts |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
])
for song in catalog:
    for preset in presets:
        c = cases[song['id'], preset]
        b, a = c['baseline'], c['optimized']
        fields = [f"{b[k]} → {a[k]}" for k in ('left', 'right', 'difficult', 'conflicts')]
        report.append(f"| {song['title']} | {preset} | {c['maxPads']} | {c['phrases']} | {' | '.join(fields)} |")
report.extend([
    '', '## Scope of the checks', '',
    'Chromium compared the displayed pads and build IDs with all 30 arrangements and exercised import, proposal, '
    'rehearsal, swap, stale-output protection, export and reopening. The independent standard-library MIDI reader '
    'checks note events, markers, motifs, launches, guide identities and the expansion of real exported triggers. '
    'The [audio checks](audio/README.md) cover two-bar excerpts with substitute Web Audio synthesis. '
    'No Live Set, original stems, real player, controller or plug-in has been tested.', '',
])
(out / 'evaluation.md').write_text('\n'.join(report), encoding='utf8')
bundle('PushFlow-MIDI.zip', sources)
entries = [(p, 'sources/'+dest) for p, dest in sources]
entries.extend((out / name, name) for name in ['evaluation.md', 'PushFlow.html'])
# Historical comparison screenshots are optional on a fresh checkout.
if (out / 'design-review.md').is_file() and (out / 'screenshots/before-gallery.png').is_file():
    entries.append((out / 'design-review.md', 'design-review.md'))
entries.extend((root/'docs'/name, 'docs/'+name) for name in ['songwriting-to-performance.md', 'performance-ergonomics.md'])
entries.extend((p, 'licenses/'+p.name) for p in (root / 'public/fonts').glob('LICENSE*'))
for module in ['fflate', 'react', 'react-dom', 'scheduler', 'react-router', 'react-router-dom',
               'lucide-react', '@tonejs/midi', 'midi-file', 'chroma-js', 'cookie', 'set-cookie-parser']:
    entries.extend((p, 'licenses/'+module.replace('/','-')+'-'+p.name)
                   for p in (root/'node_modules'/module).glob('LICENSE*') if p.is_file())
for folder in ['screenshots','guides','audio','performances']:
    entries.extend((f, f.relative_to(out)) for f in (out/folder).rglob('*') if f.is_file())
bundle('PushFlow-results.zip', entries)
