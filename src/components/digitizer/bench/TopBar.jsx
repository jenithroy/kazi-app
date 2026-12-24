/** The bar at the top: the design's name and what it comes to, undo and redo, the files, and the button everything leads to. */
import { ArrowUUpLeft, ArrowUUpRight, FilePlus, FloppyDisk, FolderOpen, Question } from "../icons";
import { DownIcon, DownloadIcon } from "./benchIcons";
import { formatMinutes } from "../../../lib/digitizer/stats";

const n = (v) => Number(v).toLocaleString("en-GB");

export default function TopBar({ api, ready, empty, filesOpen, onFiles, onOpenFile, helpOpen, onHelp, onHelpNear }) {
  const { design, summary: s } = api, colours = s ? s.colours ?? s.blocks.length : 0;
  return (
    <header className="dzb-top" data-tour="top">
      <div className="dzb-what">
        <input className="dzb-name" aria-label="Design name" title="The name of the design, and of the file" value={design.name} maxLength={60} onChange={(e) => api.setDesign({ name: e.target.value }, "coalesce")} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        <p className="dzb-facts dz-stats">
          {s && !empty ? (
            <>
              <span><b>{s.widthMm.toFixed(1)} × {s.heightMm.toFixed(1)}</b> mm</span>
              <span><b>{n(s.stitches)}</b> stitches</span>
              <span><b>{colours}</b> colour{colours === 1 ? "" : "s"}</span>
              <span title={`A guess, for one machine head at ${n(700)} stitches a minute`}><b>{formatMinutes(s.minutes)}</b></span>
            </>
          ) : <span>Picture or words in, machine file out</span>}
        </p>
      </div>
      <div className="dzb-acts" role="toolbar" aria-label="Design">
        <button type="button" className="dzb-act" onClick={api.undo} disabled={!api.canUndo} title="Undo (Ctrl+Z)"><ArrowUUpLeft size={16} aria-hidden="true" /><span>Undo</span></button>
        <button type="button" className="dzb-act" onClick={api.redo} disabled={!api.canRedo} title="Redo (Ctrl+Y)"><ArrowUUpRight size={16} aria-hidden="true" /><span>Redo</span></button>
        <i className="dzb-sep" aria-hidden="true" />
        <button type="button" className="dzb-act" onClick={api.newFile} disabled={empty} title="Start a new design"><FilePlus size={16} aria-hidden="true" /><span>New</span></button>
        <button type="button" className="dzb-act" onClick={onOpenFile} title="Open a design saved from this page, or a machine file (DST, PES, EXP, JEF, VP3, XXX)"><FolderOpen size={16} aria-hidden="true" /><span>Open</span></button>
        <button type="button" className="dzb-act" onClick={api.saveDesignFile} disabled={!design.objects.length} title="Save the design to go on with later (Ctrl+S)"><FloppyDisk size={16} aria-hidden="true" /><span>Save</span></button>
        <button type="button" className={`dzb-act${helpOpen ? " is-on" : ""}`} aria-expanded={helpOpen} onPointerEnter={onHelpNear} onFocus={onHelpNear} onClick={onHelp} title="Help (?)"><Question size={16} aria-hidden="true" /><span>Help</span></button>
      </div>
      <div className="dzb-get" data-tour="download">
        <button type="button" className="kb-btn kb-btn--primary" onClick={() => api.exportFormats(["dst"])} disabled={!ready || api.exporting} title="Save the stitch file for the machine: DST, which most industrial machines read"><DownloadIcon size={16} />Download DST</button>
        <button type="button" className="kb-btn kb-btn--primary dzb-get-more" aria-expanded={filesOpen} aria-label="Other files and machine settings" title="Other files (PES, EXP, JEF, VP3, XXX), machine settings and the print sheet" onClick={onFiles}><DownIcon size={15} /></button>
      </div>
    </header>
  );
}
