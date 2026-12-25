import React, { useEffect, useMemo, useState } from 'react';
import { Camera, CheckCircle2, Trash2, Upload, X } from 'lucide-react';
import {
  ConfidenceResult,
  InspectionRecord,
  NightVisibilityOption,
  RoadSegment,
  SightObstructionOption,
  SignVisibilityOption,
} from '../types/roadshield';

interface FieldVerificationViewProps {
  segments: RoadSegment[];
  confidences: Record<string, ConfidenceResult>;
  inspections: InspectionRecord[];
  selectedSegmentId: string;
  onSelectSegment: (id: string) => void;
  onAddInspection: (record: Omit<InspectionRecord, 'id' | 'isDemoRecord'>) => string;
  onDeleteInspection: (inspectionId: string) => void;
}

function compressImageToDataUrl(file: File, maxWidth = 800, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const FieldVerificationView: React.FC<FieldVerificationViewProps> = ({
  segments,
  confidences,
  inspections,
  selectedSegmentId,
  onSelectSegment,
  onAddInspection,
  onDeleteInspection,
}) => {
  const [segmentId, setSegmentId] = useState(selectedSegmentId);
  const [inspectorName, setInspectorName] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [gpsLocation, setGpsLocation] = useState('');
  const [isSyntheticGps, setIsSyntheticGps] = useState(true);
  const [roadWidth, setRoadWidth] = useState('');
  const [sightDistance, setSightDistance] = useState('');
  const [trafficVolume, setTrafficVolume] = useState('');
  const [signVisibility, setSignVisibility] = useState<SignVisibilityOption>('Partially Obscured');
  const [sightObstruction, setSightObstruction] = useState<SightObstructionOption>('Overgrown Vegetation');
  const [nightVisibility, setNightVisibility] = useState<NightVisibilityOption>('Poor — No Delineators');
  const [notes, setNotes] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoCaption, setPhotoCaption] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [filterSeg, setFilterSeg] = useState<'ALL' | string>('ALL');
  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; caption: string; seg: string } | null>(null);

  useEffect(() => {
    setSegmentId(selectedSegmentId);
  }, [selectedSegmentId]);

  const currentSeg = segments.find((s) => s.id === segmentId) ?? segments[0];
  const currentConf = confidences[currentSeg.id];

  const filteredInspections = useMemo(
    () => (filterSeg === 'ALL' ? inspections : inspections.filter((i) => i.segmentId === filterSeg)),
    [inspections, filterSeg],
  );

  const fillDemoGps = () => {
    setGpsLocation(`${currentSeg.midpoint[0].toFixed(4)}° N, ${currentSeg.midpoint[1].toFixed(4)}° E (Synthetic Demo)`);
    setIsSyntheticGps(true);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please attach a valid image file (JPG, PNG, or WebP).');
      return;
    }
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setPhotoDataUrl(dataUrl);
      if (!photoCaption) setPhotoCaption(file.name);
      setErrorMsg(null);
    } catch {
      setErrorMsg('Could not process the attached photograph.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!inspectorName.trim()) {
      setErrorMsg('Enter the inspecting engineer name or identifier.');
      return;
    }
    if (!gpsLocation.trim()) {
      setErrorMsg('Provide a GPS/location reference (or use the synthetic demo helper).');
      return;
    }
    const parsedWidth = roadWidth.trim() ? Number(roadWidth) : null;
    if (parsedWidth !== null && (!Number.isFinite(parsedWidth) || parsedWidth < 1 || parsedWidth > 30)) {
      setErrorMsg('Road width must be between 1.0 m and 30.0 m (or leave blank if unknown).');
      return;
    }
    const parsedSight = sightDistance.trim() ? Number(sightDistance) : null;
    if (parsedSight !== null && (!Number.isFinite(parsedSight) || parsedSight < 5 || parsedSight > 1000)) {
      setErrorMsg('Sight distance must be between 5 m and 1000 m (or leave blank if unknown).');
      return;
    }
    const parsedTraffic = trafficVolume.trim() ? Number(trafficVolume) : null;
    if (parsedTraffic !== null && (!Number.isFinite(parsedTraffic) || parsedTraffic < 0 || parsedTraffic > 100000)) {
      setErrorMsg('Traffic volume must be a non-negative PCU/day value (or leave blank if unknown).');
      return;
    }

    const prevScore = currentConf.confidenceScore;

    onAddInspection({
      segmentId,
      inspectorName: inspectorName.trim(),
      date,
      gpsLocation: gpsLocation.trim(),
      isSyntheticGps,
      roadWidthM: parsedWidth,
      sightDistanceM: parsedSight,
      trafficVolumePcu: parsedTraffic,
      signVisibility,
      sightObstruction,
      nightVisibility,
      notes: notes.trim() || 'No additional remarks recorded.',
      photoDataUrl,
      photoCaption: photoCaption.trim() || `Field photo attached for ${segmentId}`,
    });

    setSuccessMsg(`Inspection saved for ${segmentId}. Evidence status updated live (previous score: ${prevScore.toFixed(1)}/100).`);
    setRoadWidth('');
    setSightDistance('');
    setTrafficVolume('');
    setNotes('');
    setPhotoDataUrl(null);
    setPhotoCaption('');
    onSelectSegment(segmentId);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <section className="xl:col-span-6 bg-[#222426] border border-[#313438] rounded-lg p-5">
        <div className="border-b border-[#313438] pb-3 mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F4F4F0]">
              Engineer Field Inspection Form
            </h2>
            <p className="text-xs text-[#969B9A] mt-0.5">
              Submitting updates evidence completeness, screening history, and route safety status immediately.
            </p>
          </div>
          <div className="text-right text-xs tabular">
            <div className="text-[#969B9A]">Current Confidence</div>
            <div className={`font-mono font-semibold ${currentConf.requiresVerification ? 'text-[#EB8242]' : 'text-[#40B37E]'}`}>
              {currentConf.confidenceScore.toFixed(1)} / 100
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="mb-4 px-3 py-2 text-xs text-[#E05252] bg-[#E05252]/12 border border-[#E05252]/40 rounded-md">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="mb-4 px-3 py-2 text-xs text-[#40B37E] bg-[#40B37E]/12 border border-[#40B37E]/40 rounded-md flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="fv-segment" className="block font-medium text-[#D4D6D4] mb-1">Segment ID</label>
              <select
                id="fv-segment"
                value={segmentId}
                onChange={(e) => {
                  setSegmentId(e.target.value);
                  onSelectSegment(e.target.value);
                }}
                className="w-full h-9 px-2.5 bg-[#101112] border border-[#34383C] rounded-md font-mono text-[#F4F4F0]"
              >
                {segments.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} · {s.chainage} ({confidences[s.id].requiresVerification ? 'Needs verify' : 'Adequate'})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fv-date" className="block font-medium text-[#D4D6D4] mb-1">Inspection Date</label>
              <input
                id="fv-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full h-9 px-2.5 bg-[#101112] border border-[#34383C] rounded-md font-mono text-[#F4F4F0]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="fv-inspector" className="block font-medium text-[#D4D6D4] mb-1">Inspecting Engineer Name</label>
              <input
                id="fv-inspector"
                type="text"
                placeholder="e.g. A. Subramanian, AE"
                value={inspectorName}
                onChange={(e) => setInspectorName(e.target.value)}
                className="w-full h-9 px-2.5 bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0]"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="fv-gps" className="font-medium text-[#D4D6D4]">GPS / Location Reference</label>
                <button type="button" onClick={fillDemoGps} className="text-[11px] font-medium text-[#F5D500] hover:underline">
                  Use demo coords
                </button>
              </div>
              <input
                id="fv-gps"
                type="text"
                placeholder="Lat, Lon or landmark chainage"
                value={gpsLocation}
                onChange={(e) => setGpsLocation(e.target.value)}
                className="w-full h-9 px-2.5 bg-[#101112] border border-[#34383C] rounded-md font-mono text-[#F4F4F0]"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-[11px] text-[#969B9A] select-none">
            <input
              type="checkbox"
              checked={isSyntheticGps}
              onChange={(e) => setIsSyntheticGps(e.target.checked)}
              className="accent-[#F5D500]"
            />
            <span>Mark GPS reference as synthetic / demonstration entry</span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="fv-width" className="block font-medium text-[#D4D6D4] mb-1">Road Width (m)</label>
              <input
                id="fv-width"
                type="number"
                step="0.1"
                min="1"
                max="30"
                placeholder="Blank = unknown"
                value={roadWidth}
                onChange={(e) => setRoadWidth(e.target.value)}
                className="w-full h-9 px-2.5 bg-[#101112] border border-[#34383C] rounded-md font-mono tabular text-[#F4F4F0]"
              />
            </div>
            <div>
              <label htmlFor="fv-sight" className="block font-medium text-[#D4D6D4] mb-1">Sight Distance (m)</label>
              <input
                id="fv-sight"
                type="number"
                step="1"
                min="5"
                max="1000"
                placeholder="Blank = unknown"
                value={sightDistance}
                onChange={(e) => setSightDistance(e.target.value)}
                className="w-full h-9 px-2.5 bg-[#101112] border border-[#34383C] rounded-md font-mono tabular text-[#F4F4F0]"
              />
            </div>
            <div>
              <label htmlFor="fv-traffic" className="block font-medium text-[#D4D6D4] mb-1">Traffic (PCU/day)</label>
              <input
                id="fv-traffic"
                type="number"
                step="10"
                min="0"
                placeholder="Optional count"
                value={trafficVolume}
                onChange={(e) => setTrafficVolume(e.target.value)}
                className="w-full h-9 px-2.5 bg-[#101112] border border-[#34383C] rounded-md font-mono tabular text-[#F4F4F0]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="fv-sign" className="block font-medium text-[#D4D6D4] mb-1">Sign Visibility</label>
              <select
                id="fv-sign"
                value={signVisibility}
                onChange={(e) => setSignVisibility(e.target.value as SignVisibilityOption)}
                className="w-full h-9 px-2 bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0]"
              >
                <option value="Good">Good</option>
                <option value="Partially Obscured">Partially Obscured</option>
                <option value="Poor / Faded">Poor / Faded</option>
                <option value="Missing">Missing</option>
              </select>
            </div>
            <div>
              <label htmlFor="fv-obs" className="block font-medium text-[#D4D6D4] mb-1">Sight Obstruction</label>
              <select
                id="fv-obs"
                value={sightObstruction}
                onChange={(e) => setSightObstruction(e.target.value as SightObstructionOption)}
                className="w-full h-9 px-2 bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0]"
              >
                <option value="None">None</option>
                <option value="Overgrown Vegetation">Overgrown Vegetation</option>
                <option value="Sharp Bend / Terrain">Sharp Bend / Terrain</option>
                <option value="Built Structure / Hoarding">Built Structure / Hoarding</option>
                <option value="Parked Vehicles / Encroachment">Parked Vehicles / Encroachment</option>
              </select>
            </div>
            <div>
              <label htmlFor="fv-night" className="block font-medium text-[#D4D6D4] mb-1">Night Visibility</label>
              <select
                id="fv-night"
                value={nightVisibility}
                onChange={(e) => setNightVisibility(e.target.value as NightVisibilityOption)}
                className="w-full h-9 px-2 bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0]"
              >
                <option value="Adequate">Adequate</option>
                <option value="Marginal">Marginal</option>
                <option value="Poor — No Delineators">Poor — No Delineators</option>
                <option value="Unknown">Unknown</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="fv-notes" className="block font-medium text-[#D4D6D4] mb-1">Field Notes &amp; Observations</label>
            <textarea
              id="fv-notes"
              rows={3}
              placeholder="Document shoulder condition, drainage, encroachment, school hours activity, or sign defects..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full p-2.5 bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0]"
            />
          </div>

          <div className="space-y-2">
            <div className="font-medium text-[#D4D6D4]">Photograph Attachment (Compressed for Local Storage)</div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 h-9 px-3 bg-[#1B1D1F] border border-[#383C40] rounded-md text-[#F4F4F0] hover:border-[#F5D500]/50 cursor-pointer">
                <Upload className="h-3.5 w-3.5 text-[#F5D500]" />
                <span>Attach site photograph</span>
                <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
              </label>
              {photoDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setPhotoDataUrl(null);
                    setPhotoCaption('');
                  }}
                  className="text-[#E05252] hover:underline text-xs"
                >
                  Remove photo
                </button>
              )}
            </div>
            {photoDataUrl && (
              <div className="flex items-start gap-3 p-2.5 bg-[#1B1D1F] border border-[#313438] rounded-md">
                <img src={photoDataUrl} alt="Inspection preview" className="h-16 w-24 object-cover rounded border border-[#313438]" />
                <div className="flex-1 min-w-0">
                  <label htmlFor="fv-photo-caption" className="block text-[11px] text-[#969B9A] mb-1">Photo caption</label>
                  <input
                    id="fv-photo-caption"
                    type="text"
                    value={photoCaption}
                    onChange={(e) => setPhotoCaption(e.target.value)}
                    className="w-full h-8 px-2 bg-[#101112] border border-[#34383C] rounded text-xs text-[#F4F4F0]"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              className="h-10 px-5 text-xs font-semibold text-[#101112] bg-[#F5D500] hover:bg-[#D9B900] rounded-md transition-colors"
            >
              Submit Inspection Record
            </button>
          </div>
        </form>
      </section>

      <section className="xl:col-span-6 bg-[#222426] border border-[#313438] rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#313438] pb-3 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F4F4F0]">
              Submitted Inspection Records ({filteredInspections.length})
            </h2>
            <p className="text-xs text-[#969B9A] mt-0.5">
              Demo records and user-logged inspections are explicitly distinguished.
            </p>
          </div>
          <select
            value={filterSeg}
            onChange={(e) => setFilterSeg(e.target.value)}
            className="h-8 px-2 text-xs border border-[#34383C] rounded-md bg-[#101112] font-mono text-[#F4F4F0]"
            aria-label="Filter inspections by segment"
          >
            <option value="ALL">All segments</option>
            {segments.map((s) => (
              <option key={s.id} value={s.id}>{s.id}</option>
            ))}
          </select>
        </div>

        {filteredInspections.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#969B9A]">
            No inspection records match this filter.
          </div>
        ) : (
          <div className="space-y-4 max-h-[680px] overflow-y-auto pr-1">
            {filteredInspections.map((rec) => (
              <article key={rec.id} className="border border-[#313438] rounded-md p-4 space-y-3 bg-[#1B1D1F]">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-[#F5D500]">{rec.segmentId}</span>
                      <span aria-hidden="true" className="text-[#4D5257]">·</span>
                      <span className="font-mono text-[#D4D6D4]">{rec.date}</span>
                      <span aria-hidden="true" className="text-[#4D5257]">·</span>
                      <span className="text-[#D4D6D4]">{rec.inspectorName}</span>
                    </div>
                    <div className="text-[11px] text-[#969B9A] mt-0.5 font-mono">
                      {rec.gpsLocation}
                      {rec.isDemoRecord ? ' · Simulated Demo Record' : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Delete inspection record ${rec.id}?`)) onDeleteInspection(rec.id);
                    }}
                    className="p-1.5 text-[#969B9A] hover:text-[#E05252] rounded"
                    aria-label={`Delete inspection ${rec.id}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs bg-[#16181A] border border-[#2E3135] rounded p-2.5 tabular">
                  <div><span className="block text-[10px] text-[#969B9A]">Road Width</span><span className="font-mono text-[#F4F4F0]">{rec.roadWidthM !== null ? `${rec.roadWidthM.toFixed(1)} m` : 'Unknown'}</span></div>
                  <div><span className="block text-[10px] text-[#969B9A]">Sight Distance</span><span className="font-mono text-[#F4F4F0]">{rec.sightDistanceM !== null ? `${Math.round(rec.sightDistanceM)} m` : 'Unknown'}</span></div>
                  <div><span className="block text-[10px] text-[#969B9A]">Traffic Volume</span><span className="font-mono text-[#F4F4F0]">{rec.trafficVolumePcu !== null ? `${Math.round(rec.trafficVolumePcu)} PCU/d` : 'Unknown'}</span></div>
                  <div><span className="block text-[10px] text-[#969B9A]">Signs</span><span className="text-[#F4F4F0]">{rec.signVisibility}</span></div>
                  <div><span className="block text-[10px] text-[#969B9A]">Obstruction</span><span className="text-[#F4F4F0]">{rec.sightObstruction}</span></div>
                  <div><span className="block text-[10px] text-[#969B9A]">Night</span><span className="text-[#F4F4F0]">{rec.nightVisibility}</span></div>
                </div>

                <p className="text-xs text-[#D4D6D4] leading-relaxed">{rec.notes}</p>

                {rec.photoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setPreviewPhoto({ url: rec.photoDataUrl!, caption: rec.photoCaption, seg: rec.segmentId })}
                    className="flex items-center gap-3 w-full text-left p-2 bg-[#16181A] border border-[#313438] rounded hover:border-[#F5D500]/50 transition-colors"
                  >
                    <img src={rec.photoDataUrl} alt={rec.photoCaption} className="h-14 w-24 object-cover rounded border border-[#2E3135] shrink-0" />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="inline-flex items-center gap-1 font-medium text-[#F5D500]">
                        <Camera className="h-3.5 w-3.5" />
                        <span>View attached image</span>
                      </div>
                      <div className="text-[11px] text-[#969B9A] truncate mt-0.5">{rec.photoCaption}</div>
                    </div>
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {previewPhoto && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setPreviewPhoto(null)}>
          <div className="bg-[#1B1D1F] border border-[#383C40] rounded-lg max-w-2xl w-full overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#2E3135]">
              <div className="text-sm font-semibold text-[#F4F4F0]">{previewPhoto.seg} — Inspection Photo</div>
              <button type="button" onClick={() => setPreviewPhoto(null)} className="p-1 text-[#969B9A] hover:text-[#F4F4F0]" aria-label="Close photo preview">
                <X className="h-5 w-5" />
              </button>
            </div>
            <img src={previewPhoto.url} alt={previewPhoto.caption} className="w-full max-h-[70vh] object-contain bg-[#101112]" />
            <div className="px-4 py-3 text-xs text-[#969B9A]">{previewPhoto.caption}</div>
          </div>
        </div>
      )}
    </div>
  );
};
