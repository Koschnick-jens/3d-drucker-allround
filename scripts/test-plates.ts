// Bauplatten aus einer Bambu-Studio-3MF lesen (Metadata/model_settings.config): Platte, Plattenname, Objektname.
import { zipSync, strToU8 } from 'fflate';
import { parse3MF } from '../src/io/parse';

const cube = (id: number, x: number) => `<object id="${id}" type="model"><mesh><vertices>${[[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]].map(([a, b, c]) => `<vertex x="${a + x}" y="${b}" z="${c}"/>`).join('')}</vertices><triangles>${[[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]].map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('')}</triangles></mesh></object>`;
const model = `<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>${cube(1, 0)}${cube(2, 20)}${cube(3, 300)}</resources><build><item objectid="1"/><item objectid="2"/><item objectid="3"/></build></model>`;
const cfg = `<?xml version="1.0"?><config>
<object id="1"><metadata key="name" value="Figur &amp; Co"/></object>
<object id="2"><metadata key="name" value="Sockel"/></object>
<object id="3"><metadata key="name" value="Schirm"/></object>
<plate><metadata key="plater_id" value="1"/><metadata key="plater_name" value="Hauptteile"/><model_instance><metadata key="object_id" value="1"/></model_instance><model_instance><metadata key="object_id" value="2"/></model_instance></plate>
<plate><metadata key="plater_id" value="2"/><metadata key="plater_name" value=""/><model_instance><metadata key="object_id" value="3"/></model_instance></plate>
</config>`;
const zip = zipSync({ '3D/3dmodel.model': strToU8(model), 'Metadata/model_settings.config': strToU8(cfg) });
const objs = parse3MF(zip);
const got = objs.map((o) => `${o.plate}:${o.plateName ?? ''}:${o.name}`).join(' | ');
const want = '1:Hauptteile:Figur & Co | 1:Hauptteile:Sockel | 2::Schirm';
console.log(got === want ? 'OK    ' : 'FEHLER', got);
if (got !== want) { console.log('erwartet', want); process.exitCode = 1; }
