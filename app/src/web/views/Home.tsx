/** The register of designs in this project: open one, or start a new one. */
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import type { Place, ProjectMeta } from '../../shared/protocol.js';
import { api, useServerEvents } from '../api.js';

const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function Home({ place, onOpen }: { place: Place | null; onOpen(id: string): void }) {
  const [projects, setProjects] = useState<ProjectMeta[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    api.projects().then(setProjects, (reason: Error) => setError(reason.message));
  }, []);
  useEffect(refresh, [refresh]);
  useServerEvents((event) => {
    if (event.type === 'projects') refresh();
  });

  const create = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    try {
      const meta = await api.create(name);
      onOpen(meta.id);
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  const remove = async (project: ProjectMeta): Promise<void> => {
    if (!window.confirm(`Delete “${project.name}”? Its drawing, prototype and conversation are removed from disk.`)) return;
    try {
      await api.remove(project.id);
      refresh();
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  return (
    <main className="home">
      <header className="home-head">
        <h1>
          Prelude {place && <span className="home-version">v{place.version}</span>}
        </h1>
        <p>Draw a screen, point instructions at its parts, and an agent builds the prototype beside your drawing.</p>
        {place && (
          <p className="home-place">
            Designs for <strong>{place.project}</strong>, saved in <code>{place.folder}</code>
          </p>
        )}
      </header>

      <form className="home-new" onSubmit={create}>
        <label htmlFor="new-project">New design</label>
        <div className="home-new-row">
          <input id="new-project" value={name} placeholder="What are you designing?" autoComplete="off" onChange={(event) => setName(event.target.value)} />
          <button type="submit" className="button button-primary" disabled={name.trim() === ''}>
            Start drawing
          </button>
        </div>
      </form>

      {error && (
        <p className="home-error" role="alert">
          {error}
        </p>
      )}

      {projects && projects.length > 0 && (
        <table className="register">
          <thead>
            <tr>
              <th scope="col">Design</th>
              <th scope="col">Revision</th>
              <th scope="col">Last change</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {projects.map((project) => (
              <tr key={project.id}>
                <th scope="row">
                  <button type="button" className="register-open" onClick={() => onOpen(project.id)}>
                    {project.name}
                  </button>
                </th>
                <td>{project.revision === 0 ? 'Not built' : `r${project.revision}`}</td>
                <td>{dateFormat.format(new Date(project.updatedAt))}</td>
                <td className="register-actions">
                  <button type="button" className="link-button" onClick={() => void remove(project)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {projects && projects.length === 0 && <p className="home-empty">No designs yet. Name one above to open a blank sheet.</p>}
    </main>
  );
}
