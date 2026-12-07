// A page that exists in the sidebar but has no content yet (Marketing,
// Training, Ask AI; owner request 2026-12-07): the page's tile, its name, a
// status pill and one or two plain sentences. Shows no numbers, so nothing
// here can be mistaken for data.

import SectionIcon from "./SectionIcon";
import type { SectionIconName } from "./sections";

export default function PagePlaceholder({ icon, title, pill, children }: { icon: SectionIconName; title: string; pill: string; children: React.ReactNode }) {
  return (
    <div className="page placeholder-page">
      <div className="placeholder-card">
        <SectionIcon name={icon} size={88} className="is-playing" />
        <div className="placeholder-kicker">{pill}</div>
        <h1 className="placeholder-title">{title}</h1>
        <p className="placeholder-text">{children}</p>
      </div>
    </div>
  );
}
