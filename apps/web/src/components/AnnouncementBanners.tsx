import { useQuery } from '@tanstack/react-query';
import { Info, Wrench, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.js';

const iconProps = { size: 16, strokeWidth: 1.5, 'aria-hidden': true } as const;

/** Bandeaux fermés sur cet appareil : un bandeau fermé ne revient pas. */
const STORAGE_KEY = 'obsio.bandeaux-fermes';

function readDismissed(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Message de l'équipe Obsio (nouveauté, maintenance prévue), publié depuis la console pour une
 * période. Relu toutes les 10 minutes ; chacun le ferme pour soi.
 */
export function AnnouncementBanners() {
  const { data } = useQuery({
    queryKey: ['bandeaux'],
    queryFn: api.banners,
    refetchInterval: 10 * 60_000,
    staleTime: 60_000,
  });
  const [dismissed, setDismissed] = useState(readDismissed);
  const shown = (data ?? []).filter((banner) => !dismissed.includes(banner.id));
  if (shown.length === 0) return null;

  function dismiss(id: string) {
    // On ne garde que les bandeaux encore en cours, pour que la liste ne grandisse pas.
    const next = [...dismissed.filter((d) => data?.some((b) => b.id === d)), id];
    setDismissed(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Stockage refusé (navigation privée) : fermé jusqu'au rechargement seulement.
    }
  }

  return (
    <div className="announce-banners">
      {shown.map((banner) => (
        <div key={banner.id} className={`announce-banner ${banner.level}`} role="status">
          {banner.level === 'maintenance' ? <Wrench {...iconProps} /> : <Info {...iconProps} />}
          <p>{banner.message}</p>
          <button
            type="button"
            className="quiet icon-only"
            aria-label="Fermer ce message"
            onClick={() => dismiss(banner.id)}
          >
            <X {...iconProps} />
          </button>
        </div>
      ))}
    </div>
  );
}
