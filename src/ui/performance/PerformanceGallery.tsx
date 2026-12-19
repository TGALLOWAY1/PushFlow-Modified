import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { strFromU8, unzipSync } from 'fflate';
import { importSong } from '../../performance/importSong';
import { arrange } from '../../performance/planner';
import { projectFor } from '../../performance/project';
import type { Manifest, Plan } from '../../performance/types';
import { Studio } from './Studio';
import { Discover, LibraryNav, load } from './Discovery';
import './performance.css';

export default function PerformanceGallery({ sources }: { sources?: Record<string, string> }) {
  const { songId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [catalog, setCatalog] = useState<Manifest[]>([]);
  const [opened, setOpened] = useState<Plan>();
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void load('catalog.json', sources)
      .then((r) => r.json())
      .then(setCatalog)
      .catch((e) => setError(e.message));
  }, [sources]);
  useEffect(() => {
    setOpened(undefined);
    if (!songId || !catalog.length) return;
    let valid = true;
    const hint = catalog.find((s) => s.id === songId);
    if (!hint) {
      setError('Unknown song. Choose another example.');
      return;
    }
    void load(hint.id + '.mid', sources)
      .then((r) => r.arrayBuffer())
      .then((bytes) => {
        if (valid) {
          setError('');
          setOpened(arrange(projectFor(importSong(new Uint8Array(bytes), hint.title, hint))));
        }
      })
      .catch((e) => {
        if (valid) setError(e.message);
      });
    return () => {
      valid = false;
    };
  }, [catalog, songId, sources]);

  async function openFile(f: File) {
    setError('');
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (/\.(zip|json)$/i.test(f.name)) {
        const data = /\.zip$/i.test(f.name)
          ? unzipSync(bytes, { filter: (e) => e.name === 'plan.json' && e.originalSize < 5e7 })['plan.json']
          : bytes;
        if (!data) throw Error('Choose a PushFlow package with plan.json.');
        const saved: Plan = JSON.parse(strFromU8(data));
        if (!saved.project?.song?.notes || !saved.version)
          throw Error('This file does not contain a performance plan.');
        const plan = arrange(saved.project);
        if (plan.version !== saved.version)
          throw Error('This plan has a different revision. Import its source MIDI to rebuild.');
        setOpened(plan);
      } else {
        const match = catalog.find((s) => s.id + '.mid' === f.name);
        let hint: Manifest | undefined;
        if (match) {
          const original = new Uint8Array(await (await load(f.name, sources)).arrayBuffer());
          if (original.length === bytes.length && original.every((b, i) => b === bytes[i])) hint = match;
        }
        setOpened(arrange(projectFor(importSong(bytes, f.name, hint))));
      }
    } catch (e) {
      setError('Import failed. ' + String(e));
    }
  }

  return (
    <div className={opened ? 'pf-show' : undefined}>
      {opened ? (
        <Studio
          initial={opened}
          startPractice={params.get('practice') === '1'}
          onClose={() => {
            setOpened(undefined);
            setError('');
            navigate('/performances');
          }}
        />
      ) : (
        <div className="pd-home">
          <LibraryNav offline={!!sources}>
            <input
              aria-label="Import performance file"
              hidden
              type="file"
              ref={file}
              accept=".mid,.midi,.json,.zip"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void openFile(f);
                e.target.value = '';
              }}
            />

            <button
              className="pd-action pd-neutral"
              aria-label="Import MIDI or package"
              title="Import MIDI or a performance package"
              onClick={() => file.current?.click()}
            >
              <Upload size={16} /> Import MIDI
            </button>
          </LibraryNav>
          <main className="pd-container">
            {error && (
              <p className="pd-message" role="alert">
                {error}
              </p>
            )}
            {!error && (songId || !catalog.length) && (
              <p className="pd-preparing" role="status">
                Preparing your performance…
              </p>
            )}
            <Discover catalog={catalog} sources={sources} />
          </main>
        </div>
      )}
    </div>
  );
}
