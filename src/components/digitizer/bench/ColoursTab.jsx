/** The Colours tab: the threads and the cloth of the whole design, versions of it in other colours, and the thread chart. */
import { ColorField, Group, Row } from "../Controls";
import { ChartGroup, ThreadsUsed, ToneGroup, WaysGroup } from "../ColourTools";

export default function ColoursTab({ api }) {
  return (
    <>
      <Group title="Cloth"><Row label="Colour"><ColorField value={api.design.fabricColor} label="Cloth colour" onChange={(hex) => api.setFabricColor(hex)} /></Row></Group>
      <ThreadsUsed api={api} />
      <WaysGroup api={api} />
      <ToneGroup api={api} />
      <ChartGroup api={api} />
    </>
  );
}
