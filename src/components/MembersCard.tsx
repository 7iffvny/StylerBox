import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import type { CloudSync } from '../hooks/useCloudSync';
import { formatBytes } from '../lib/dataSafety';
import { FREE_FILE_STORAGE_BYTES } from '../lib/storageReport';
import { listMembers, type Member } from '../lib/supabaseSync';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** The last sign of life: people stay signed in for months, so a sign-in alone looks stale. */
export function lastActive(m: Pick<Member, 'lastSignInAt' | 'lastChangeAt'>): string | undefined {
  const times = [m.lastSignInAt, m.lastChangeAt].filter((t): t is string => Boolean(t));
  return times.sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}

/** Who has an account. The database only answers the owner, so nobody else ever sees this card. */
export function MembersCard({ cloud }: { cloud: CloudSync }) {
  const [members, setMembers] = useState<Member[]>([]);
  const { config, builtIn, user } = cloud;

  useEffect(() => {
    let active = true;
    setMembers([]);
    if (!config || !builtIn || !user) return;
    listMembers(config)
      .then((list) => active && setMembers(list))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [config, builtIn, user]);

  if (!members.length) return null;
  const used = members.reduce((sum, m) => sum + m.photoBytes, 0);

  return (
    <section className="card card-pad stack-md">
      <div className="row-between">
        <div className="row">
          <Users size={19} style={{ color: 'var(--accent)' }} />
          <h2 className="section-title">Members</h2>
        </div>
        <span className="text-xs muted">Only you can see this</span>
      </div>
      <p className="text-sm secondary" style={{ margin: 0 }}>
        {members.length} {members.length === 1 ? 'person has' : 'people have'} an account. Everyone&apos;s photos use{' '}
        {formatBytes(used)} of the free {formatBytes(FREE_FILE_STORAGE_BYTES)}.
      </p>
      <ul className="member-list">
        {members.map((m) => {
          const active = lastActive(m);
          return (
            <li key={m.id} className="member-row">
              <div className="member-who">
                <strong className="text-sm">{m.email}</strong>
                {m.id === user?.id && <span className="pill pill-soft text-xs">You</span>}
              </div>
              <div className="text-xs muted">
                Joined {day(m.joinedAt)}
                {active ? ` · Last active ${day(active)}` : ' · Never signed in'} · {m.pieces}{' '}
                {m.pieces === 1 ? 'piece' : 'pieces'}
                {m.photoBytes > 0 && ` · ${formatBytes(m.photoBytes)} of photos`}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
