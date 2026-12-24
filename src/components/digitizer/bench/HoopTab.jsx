/** The Hoop tab: the hoop the design is for, the cloth and its colour, and how much thread goes on it. */
import { ColorField, Group, Row } from "../Controls";
import { HoopRows } from "../sections";

export default function HoopTab({ api }) {
  return (
    <Group title="Hoop and cloth">
      <Row label="Cloth colour"><ColorField value={api.design.fabricColor} label="Cloth colour" onChange={(hex) => api.setFabricColor(hex)} /></Row>
      <HoopRows api={api} />
    </Group>
  );
}
