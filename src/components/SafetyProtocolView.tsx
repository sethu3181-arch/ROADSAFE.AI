import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  HelpCircle,
  Navigation,
  Radio,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { ModuleId } from '../types/roadshield';

export interface SafetyProtocolItem {
  id: string;
  category: 'verified' | 'caution' | 'conflict' | 'unassessed' | 'unavailable';
  title: string;
  location: string;
  distanceLabel: string | null;
  evidenceStatus: string;
  description: string;
  precaution: string;
  source: string;
  lastVerified: string | null;
}

interface SafetyProtocolViewProps {
  liveLocationLabel: string | null;
  hasLiveFix: boolean;
  riskAvailable: boolean;
  riskMessage: string | null;
  activeConflictCount: number;
  items: SafetyProtocolItem[];
  cameraPermission: 'prompt' | 'granted' | 'denied' | 'unsupported';
  cameraError: string | null;
  onRequestCamera: () => Promise<boolean>;
  onNavigate: (module: ModuleId) => void;
}

const CATEGORY_META: Record<
  SafetyProtocolItem['category'],
  { label: string; color: string; bg: string; border: string; icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }> }
> = {
  verified: {
    label: 'Verified concern',
    color: '#E05252',
    bg: 'bg-[#E05252]/12',
    border: 'border-[#E05252]/40',
    icon: ShieldAlert,
  },
  caution: {
    label: 'Caution',
    color: '#E6A23C',
    bg: 'bg-[#E6A23C]/12',
    border: 'border-[#E6A23C]/40',
    icon: AlertTriangle,
  },
  conflict: {
    label: 'Potential vehicle conflict',
    color: '#EB8242',
    bg: 'bg-[#EB8242]/12',
    border: 'border-[#EB8242]/45',
    icon: Radio,
  },
  unassessed: {
    label: 'Unassessed location',
    color: '#A799C4',
    bg: 'bg-[#8B7AA8]/14',
    border: 'border-[#8B7AA8]/45',
    icon: HelpCircle,
  },
  unavailable: {
    label: 'Unavailable information',
    color: '#969B9A',
    bg: 'bg-[#222426]',
    border: 'border-[#383C40]',
    icon: HelpCircle,
  },
};

export const SafetyProtocolView: React.FC<SafetyProtocolViewProps> = ({
  liveLocationLabel,
  hasLiveFix,
  riskAvailable,
  riskMessage,
  activeConflictCount,
  items,
  cameraPermission,
  cameraError,
  onRequestCamera,
  onNavigate,
}) => {
  const [filter, setFilter] = useState<'all' | SafetyProtocolItem['category']>('all');
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoNote, setPhotoNote] = useState('');
  const [photoSavedMsg, setPhotoSavedMsg] = useState<string | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const displayItems: SafetyProtocolItem[] =
    items.length > 0
      ? items
      : [
          {
            id: 'status-location',
            category: riskAvailable ? 'caution' : 'unassessed',
            title: hasLiveFix
              ? liveLocationLabel || 'Your current area'
              : 'No location or route selected yet',
            location: hasLiveFix
              ? liveLocationLabel || 'Current road'
              : 'Enable Live Location or plan a route',
            distanceLabel: null,
            evidenceStatus: riskAvailable ? 'Connected' : 'No hazard records available',
            description:
              riskMessage ||
              'No live road hazard evaluation data is currently available for this location. Unassessed roads are never treated as safe.',
            precaution:
              'Drive within posted speed limits, watch for pedestrians and side-road traffic, and rely on official road signage.',
            source: riskAvailable ? 'Connected Hazard Service' : 'Unavailable',
            lastVerified: null,
          },
        ];

  const filtered = filter === 'all' ? displayItems : displayItems.filter((i) => i.category === filter);

  const handlePhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      setPhotoPreview(String(reader.result));
      setPhotoSavedMsg(null);
    };
    reader.readAsDataURL(file);
  };

  const handleCaptureClick = async () => {
    const ok = await onRequestCamera();
    if (ok) cameraInputRef.current?.click();
  };

  return (
    <div className="space-y-5 max-w-5xl">
      <section className="bg-[#1B1D1F] border border-[#2E3135] rounded-lg p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h2 className="font-display text-lg font-semibold text-[#F4F4F0]">
            Safety Protocol &amp; Road Advisories
          </h2>
          <p className="text-xs text-[#969B9A] leading-relaxed">
            Clear, plain-language guidance for your current road, active route, and upcoming junctions. RoadShield distinguishes verified concerns from unassessed locations and never guarantees that any route is safe.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate('route')}
            className="h-9 px-3.5 rounded-md bg-[#F5D500] hover:bg-[#D9B900] text-[#101112] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Navigation className="h-3.5 w-3.5" />
            <span>Open Navigation</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('guardian')}
            className="h-9 px-3.5 rounded-md bg-[#222426] border border-[#383C40] hover:border-[#F5D500]/50 text-[#F4F4F0] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Radio className="h-3.5 w-3.5" />
            <span>Live Guardian ({activeConflictCount})</span>
          </button>
        </div>
      </section>

      {/* Warning Category Filter */}
      <div className="flex flex-wrap gap-2 text-xs">
        {(
          [
            { id: 'all', label: 'All Advisories' },
            { id: 'verified', label: 'Verified concern' },
            { id: 'caution', label: 'Caution' },
            { id: 'conflict', label: 'Vehicle conflict' },
            { id: 'unassessed', label: 'Unassessed' },
            { id: 'unavailable', label: 'Unavailable' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`h-8 px-3 rounded-md border font-medium transition-colors ${
              filter === tab.id
                ? 'bg-[#F5D500] text-[#101112] border-[#F5D500]'
                : 'bg-[#222426] border-[#313438] text-[#969B9A] hover:text-[#F4F4F0]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Advisory Cards */}
      <section className="space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-[#222426] border border-[#313438] rounded-lg p-6 text-center text-xs text-[#969B9A]">
            No items in this category right now. Always stay alert and follow official road signage.
          </div>
        ) : (
          filtered.map((item) => {
            const meta = CATEGORY_META[item.category];
            const Icon = meta.icon;
            return (
              <article
                key={item.id}
                className={`rounded-lg border p-5 space-y-3 ${meta.bg} ${meta.border}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <Icon className="h-4.5 w-4.5 shrink-0 mt-0.5" style={{ color: meta.color }} />
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: meta.color }}>
                        {meta.label}
                      </div>
                      <h3 className="font-display text-base font-semibold text-[#F4F4F0] mt-0.5">
                        {item.title}
                      </h3>
                      <div className="text-xs text-[#969B9A] mt-0.5">
                        {item.location}
                        {item.distanceLabel ? ` · ${item.distanceLabel}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="text-right text-[11px] text-[#969B9A]">
                    <div>Evidence: <span className="text-[#F4F4F0]">{item.evidenceStatus}</span></div>
                    <div>Source: {item.source}</div>
                    {item.lastVerified && <div>Last checked: {item.lastVerified}</div>}
                  </div>
                </div>

                <p className="text-xs text-[#D4D6D4] leading-relaxed">{item.description}</p>

                <div className="bg-[#16181A]/80 border border-white/10 rounded-md px-3.5 py-2.5 text-xs">
                  <span className="font-semibold text-[#F5D500]">Recommended precaution: </span>
                  <span className="text-[#F4F4F0]">{item.precaution}</span>
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* Optional Driver Road Hazard Photo Report (On-Demand Camera / Upload) */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3 text-xs">
        <div className="space-y-1">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">
            Report a Road Hazard Photo (Optional)
          </h3>
          <p className="text-[#969B9A] leading-relaxed">
            Only use this while safely parked. Your camera is never activated automatically — choose to take a photo now or upload an existing image from your device.
          </p>
        </div>

        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handlePhotoFile}
          className="hidden"
        />
        <input
          ref={uploadInputRef}
          type="file"
          accept="image/*"
          onChange={handlePhotoFile}
          className="hidden"
        />

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleCaptureClick()}
            disabled={cameraPermission === 'denied' || cameraPermission === 'unsupported'}
            className="h-9 px-3.5 rounded-md bg-[#1B1D1F] border border-[#383C40] hover:border-[#F5D500]/50 text-[#F4F4F0] font-medium inline-flex items-center gap-1.5 disabled:opacity-45"
          >
            <Camera className="h-3.5 w-3.5 text-[#F5D500]" />
            <span>Capture Photo</span>
          </button>
          <button
            type="button"
            onClick={() => uploadInputRef.current?.click()}
            className="h-9 px-3.5 rounded-md bg-[#1B1D1F] border border-[#383C40] hover:border-[#F5D500]/50 text-[#F4F4F0] font-medium inline-flex items-center gap-1.5"
          >
            <Upload className="h-3.5 w-3.5 text-[#F5D500]" />
            <span>Upload Existing Photo</span>
          </button>
        </div>

        {cameraError && <div className="text-[11px] text-[#E6A23C]">{cameraError}</div>}

        {photoPreview && (
          <div className="bg-[#16181A] border border-[#313438] rounded-md p-3 space-y-2.5">
            <img
              src={photoPreview}
              alt="Attached road hazard preview"
              className="max-h-48 rounded border border-[#2E3135] object-contain"
            />
            <input
              type="text"
              value={photoNote}
              onChange={(e) => setPhotoNote(e.target.value)}
              placeholder="Optional note (e.g. fallen branch near shoulder)"
              className="w-full h-9 px-3 bg-[#101112] border border-[#34383C] rounded text-[#F4F4F0]"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setPhotoSavedMsg('Draft photo note prepared locally on this device (cloud hazard submission requires a connected evaluation service).');
                }}
                className="h-8.5 px-3.5 rounded bg-[#F5D500] text-[#101112] font-semibold"
              >
                Save Local Note
              </button>
              <button
                type="button"
                onClick={() => {
                  setPhotoPreview(null);
                  setPhotoNote('');
                  setPhotoSavedMsg(null);
                }}
                className="h-8.5 px-3 rounded border border-[#383C40] text-[#969B9A] hover:text-[#F4F4F0]"
              >
                Remove Photo
              </button>
            </div>
            {photoSavedMsg && (
              <div className="text-[11px] text-[#40B37E] inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>{photoSavedMsg}</span>
              </div>
            )}
          </div>
        )}
      </section>

      <div className="text-[11px] text-[#969B9A] leading-relaxed">
        Safety note: RoadShield advisories support driver awareness and never replace official traffic signs, speed limits, road conditions, or emergency instructions.
      </div>
    </div>
  );
};
