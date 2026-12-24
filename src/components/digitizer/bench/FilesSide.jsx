/** What the arrow beside Download opens over the right side: every kind of file, what the design comes to, sewing it in parts, the machine's settings and the threads. */
import { X } from "../icons";
import { DesignFacts, MachineSettings, SaveFormats, ThreadOrder } from "../StitchPanel";
import HoopParts from "../HoopParts";

export default function FilesSide({ api, onClose }) {
  return (
    <>
      <div className="dzb-chosen">
        <b>Files and machine</b>
        <button type="button" className="dz-card-x" aria-label="Close" title="Back to the stitches" onClick={onClose}><X size={14} aria-hidden="true" /></button>
      </div>
      <div className="dz-panel dzb-stitching">
        {!api.design.objects.some((o) => o.visible) && !api.stitches
          ? <div className="dz-first"><h3>Nothing to save yet</h3><p>Add a picture, some words or a shape first.</p></div>
          : <><SaveFormats api={api} /><DesignFacts api={api} />{!api.stitches?.imported && <HoopParts api={api} />}<MachineSettings api={api} /><ThreadOrder api={api} /></>}
      </div>
    </>
  );
}
