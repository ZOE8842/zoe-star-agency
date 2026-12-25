"use client";

import { useState } from "react";
import Link from "next/link";
import { updateUserRole, updateUserStatus } from "./[id]/actions";
import { useProfileChange } from "./useProfileChange";
import { ROLES, STATUSES } from "./options";

interface User {
  id: string;
  email: string | null;
  tiktok_username: string;
  display_name: string;
  role: string;
  status: string;
  joined_at: string;
}

export function UserRow({ user, isAdmin, search = "" }: { user: User; isAdmin: boolean; search?: string }) {
  const { saving, error, save } = useProfileChange();
  const [role, setRole] = useState(user.role);
  const [status, setStatus] = useState(user.status);
  return (
    <tr className="border-t border-champagne/10 hover:bg-champagne/5">
      <td className="px-4 py-3 text-sm text-cream font-medium">
        <Link prefetch={false} href={`/portal/admin/users/${user.id}${search}`} className="hover:text-champagne transition-colors">
          {user.display_name || user.tiktok_username || "Profil öffnen"}
        </Link>
        {error && <p role="status" className="text-red-300 text-xs">{error}</p>}
      </td>
      <td className="px-4 py-3 text-sm text-cream/70">@{user.tiktok_username}</td>
      <td className="px-4 py-3 text-sm text-cream/60">{user.email}</td>
      <td className="px-4 py-3">
        {isAdmin ? (
          <select
            aria-label={`Rolle für ${user.display_name}`}
            value={role}
            onChange={event => {
              const next = event.target.value;
              void save(() => updateUserRole(user.id, next, role), () => setRole(next));
            }}
            disabled={saving}
            className="bg-ink border border-champagne/30 px-2 py-1 text-cream text-xs uppercase tracking-[0.15em] focus:border-champagne focus:outline-none"
          >
            {ROLES.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        ) : role}
      </td>
      <td className="px-4 py-3">
        {isAdmin ? (
          <select
            aria-label={`Status für ${user.display_name}`}
            value={status}
            onChange={event => {
              const next = event.target.value;
              void save(() => updateUserStatus(user.id, next, status), () => setStatus(next));
            }}
            disabled={saving}
            className="bg-ink border border-champagne/30 px-2 py-1 text-cream text-xs uppercase tracking-[0.15em] focus:border-champagne focus:outline-none"
          >
            {STATUSES.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        ) : status}
      </td>
      <td className="px-4 py-3 text-cream/40 text-[10px] uppercase tracking-[0.2em]">
        {new Date(user.joined_at).toLocaleDateString("de-DE")}
      </td>
    </tr>
  );
}
