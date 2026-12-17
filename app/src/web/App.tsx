import { useEffect, useState } from 'react';
import type { Place } from '../shared/protocol.js';
import { api, useStopped } from './api.js';
import { Home } from './views/Home.js';
import { Workbench } from './views/Workbench.js';

/** The open design is in the address, as `#/p/<id>`, so a reload stays on it. */
function projectFromHash(): string | null {
  return /^#\/p\/([a-z0-9-]+)$/.exec(window.location.hash)?.[1] ?? null;
}

export function App() {
  const [project, setProject] = useState(projectFromHash);
  const [place, setPlace] = useState<Place | null>(null);
  const stopped = useStopped();

  useEffect(() => {
    api.place().then(
      (found) => {
        setPlace(found);
        document.title = `${found.project} - Prelude`;
      },
      () => undefined,
    );
  }, []);

  useEffect(() => {
    const onHashChange = (): void => setProject(projectFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return (
    <>
      {project ? (
        <Workbench
          key={project}
          id={project}
          onHome={() => {
            window.location.hash = '';
          }}
        />
      ) : (
        <Home
          place={place}
          onOpen={(id) => {
            window.location.hash = `#/p/${id}`;
          }}
        />
      )}
      {stopped && (
        <div className="stopped" role="alertdialog" aria-labelledby="stopped-title" aria-describedby="stopped-text">
          <div className="stopped-note">
            <h2 id="stopped-title">Prelude has stopped</h2>
            <p id="stopped-text">
              Changes are no longer saved. Type <code>/prelude:design</code> in Claude to open it again, then close this page.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
