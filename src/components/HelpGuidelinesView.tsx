import React from 'react';
import { HelpCircle, Locate, Radio, ShieldCheck } from 'lucide-react';

export const HelpGuidelinesView: React.FC = () => {
  return (
    <div className="space-y-5 max-w-3xl text-xs leading-relaxed">
      <section className="bg-[#1B1D1F] border border-[#2E3135] rounded-lg p-5 space-y-2">
        <div className="flex items-center gap-2 text-[#F5D500]">
          <HelpCircle className="h-4.5 w-4.5" />
          <h2 className="font-display text-lg font-semibold text-[#F4F4F0]">
            Help &amp; Support
          </h2>
        </div>
        <p className="text-[#969B9A]">
          RoadShield helps drivers navigate with clearer road awareness, upcoming junction warnings, and optional privacy-first alerts from nearby participating drivers. It never guarantees that a road is safe and never replaces posted road signs or attentive driving.
        </p>
      </section>

      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
        <div className="flex items-center gap-2 text-[#F4F4F0] font-semibold">
          <Locate className="h-4 w-4 text-[#F5D500]" />
          <span>How Permissions Work</span>
        </div>
        <ul className="list-disc pl-5 space-y-1.5 text-[#D4D6D4]">
          <li><strong>Location:</strong> Requested only when you tap Enable Location or Start Drive. You can pause, stop, or delete temporary location data at any time. In a web browser, updates may pause when the tab is closed.</li>
          <li><strong>Notifications:</strong> Optional safety alerts for hazards, conflicts, and navigation. Requested only when you choose to turn them on.</li>
          <li><strong>Microphone:</strong> Used only when you press the voice button to speak a destination or question. RoadShield never listens in the background and never needs microphone access to play audio.</li>
          <li><strong>Camera:</strong> Used only if you choose to take a road hazard photo while parked. Uploading an existing photo works without camera access.</li>
          <li><strong>Bluetooth:</strong> Optional for compatible accessories and never required for navigation or Live Guardian.</li>
        </ul>
      </section>

      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
        <div className="flex items-center gap-2 text-[#F4F4F0] font-semibold">
          <Radio className="h-4 w-4 text-[#F5D500]" />
          <span>About Live Guardian &amp; Unassessed Roads</span>
        </div>
        <ul className="list-disc pl-5 space-y-1.5 text-[#D4D6D4]">
          <li>Live Guardian sharing is strictly off by default and separate from your device location permission.</li>
          <li>Other drivers never see your name, phone number, or exact live location.</li>
          <li>When hazard information is unavailable for a road, RoadShield labels it <strong>Unassessed</strong> rather than assuming it is safe.</li>
          <li>If you are in an emergency, always contact local emergency services directly.</li>
        </ul>
      </section>

      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-2 text-[#D4D6D4]">
        <div className="flex items-center gap-2 text-[#F4F4F0] font-semibold">
          <ShieldCheck className="h-4 w-4 text-[#40B37E]" />
          <span>How to Re-enable a Blocked Permission</span>
        </div>
        <p className="text-[#969B9A]">
          If you previously denied Location, Notifications, Microphone, or Camera, click the lock or site-settings icon beside your browser&rsquo;s address bar, change the permission to <strong>Allow</strong>, and refresh the page.
        </p>
      </section>
    </div>
  );
};
