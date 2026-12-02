import test from 'node:test';
import assert from 'node:assert/strict';
import { formatRoomComparison } from '../src/modules/ai/ai.requests.js';

const categories=[
  {slug:'doble',name:'Doble - 2 Camas',capacity:2,bed_description:'2 camas de 1½ plazas'},
  {slug:'triple',name:'Triple - 3 Camas',capacity:3,bed_description:'3 camas de 1½ plazas'},
  {slug:'familiar',name:'Familiar 1',capacity:5,bed_description:'2 camas de 2 plazas + 3 camas de 1½ plazas'},
  {slug:'familiar-2',name:'Familiar 2',capacity:5,bed_description:'1 cama de 2 plazas + 2 camas de 1½ plazas + 1 cama de 1 plaza'},
];
const options=categories.slice(0,3).map(c=>({category_slug:c.slug}));

test('la comparación real explica camas de Triple y la Familiar mostrada, sin catálogo ni capacidad adicional',()=>{
  const reply=formatRoomComparison(categories,'¿Cuál es la diferencia entre triple y familiar?','es',{quoteOptions:options});
  assert.match(reply,/diferencia.*camas/i);
  assert.match(reply,/Triple - 3 Camas: 3 camas de 1½ plazas/);
  assert.match(reply,/Familiar 1: 5 camas: 2 de 2 plazas y 3 de 1½ plazas/);
  assert.doesNotMatch(reply,/Familiar 2|capacidad|servicios|S\/|reservar|https:/);
  assert(reply.length<280);
});

test('Familiar 2 explícita no se mezcla con Familiar 1 y conserva cada tamaño de cama',()=>{
  const reply=formatRoomComparison(categories,'Compara Triple y Familiar 2','es',{quoteOptions:options});
  assert.match(reply,/Familiar 2: 4 camas: 1 de 2 plazas, 2 de 1½ plazas y 1 de 1 plaza/);
  assert.doesNotMatch(reply,/Familiar 1/);
});

test('una familiar ambigua sin contexto se aclara antes de enumerar camas de categorías distintas',()=>{
  const reply=formatRoomComparison(categories,'Compara Triple y Familiar');
  assert.match(reply,/Familiar 1.*Familiar 2.*\?/);
  assert.doesNotMatch(reply,/camas de|capacidad para/);
});

test('se comparan ambas familiares si se mencionan las dos de forma explícita',()=>{
  const reply=formatRoomComparison(categories,'Diferencias entre Familiar 1 y Familiar 2');
  assert.match(reply,/Familiar 1: 5 camas/);
  assert.match(reply,/Familiar 2: 4 camas/);
  assert.doesNotMatch(reply,/Triple|Doble|capacidad/);
});

test('capacidad se añade cuando se pregunta por ella y las medidas desconocidas no se inventan',()=>{
  const capacity=formatRoomComparison(categories,'Compara la capacidad de Triple y Familiar 1');
  assert.match(capacity,/Triple - 3 Camas:.*capacidad para 3 personas/);
  assert.match(capacity,/Familiar 1:.*capacidad para 5 personas/);
  const size=formatRoomComparison(categories,'Compara el tamaño de la habitación Triple y Familiar 1');
  assert.match(size,/no (?:tengo|tenemos).*medidas confirmadas/i);
  assert.doesNotMatch(size,/\d+\s*m[²2]|más (?:grande|amplia)/);
});

test('camas iguales no generan diferencias inventadas y se respeta el idioma',()=>{
  const same=categories.slice(0,2).map(c=>({...c,capacity:2,bed_description:'2 camas de 1½ plazas'}));
  assert.match(formatRoomComparison(same,'Compara Doble y Triple'),/mismas camas/i);
  const en=formatRoomComparison(categories,'Compare Triple and Familiar 1','en');
  assert.match(en,/difference.*beds/i);
  assert.doesNotMatch(en,/capacidad|Familiar 2/);
});

test('un detalle de camas faltante no se interpreta como igualdad ni como un tamaño conocido',()=>{
  const unknown=categories.slice(0,2).map(c=>({...c,bed_description:null}));
  const differentCapacity=formatRoomComparison(unknown,'Compara Doble y Triple');
  assert.match(differentCapacity,/capacidad/);
  assert.doesNotMatch(differentCapacity,/mismas camas|camas de|más grande/);
  const sameCapacity=formatRoomComparison(unknown.map(c=>({...c,capacity:2})),'Compara Doble y Triple');
  assert.match(sameCapacity,/detalle de camas no confirmado/);
  assert.doesNotMatch(sameCapacity,/mismas camas/);
});

test('piso y vista se comparan solo si ambas categorías tienen datos confirmados distintos',()=>{
  const source=categories.map(c=>({...c,description:c.slug==='familiar'?'Segundo piso, vista interior. Desayuno incluido.':
    c.slug==='familiar-2'?'Cuarto piso, acceso directo a terraza y vista al mar. Desayuno incluido.':'Vista interior.'}));
  const reply=formatRoomComparison(source,'Compara Familiar 1 y Familiar 2');
  assert.match(reply,/Familiar 1:.*2\.º piso; vista interior/);
  assert.match(reply,/Familiar 2:.*4\.º piso; vista al mar/);
  assert.match(reply,/Familiar 2:.*acceso directo a la terraza compartida/);
  assert.doesNotMatch(reply,/desayuno|capacidad/i);
  const shared=formatRoomComparison(source,'Compara Triple y Familiar 1');
  assert.doesNotMatch(shared,/piso|vista interior/);
});

test('categorías con las mismas camas explican su diferencia de vista sin divulgar unidades ni prometer disponibilidad',()=>{
  const source=[{slug:'matrimonial',name:'Matrimonial Estándar',capacity:2,bed_description:'1 cama de 2 plazas',description:'Vista interior.'},
    {slug:'matrimonial-ejecutiva',name:'Matrimonial Ejecutiva',capacity:2,bed_description:'1 cama de 2 plazas',description:'La unidad 505 tiene vista al mar; las demás tienen vista interior.'}];
  const reply=formatRoomComparison(source,'Compara Matrimonial Estándar y Matrimonial Ejecutiva');
  assert.match(reply,/Matrimonial Estándar: vista interior/);
  assert.match(reply,/Matrimonial Ejecutiva: vista interior y vista al mar, según la habitación/);
  assert.doesNotMatch(reply,/505|cama|disponible|más grande|capacidad/);
  source[1].description='La unidad 505 tiene vista al mar desde segunda fila; las demás tienen vista interior.';
  assert.match(formatRoomComparison(source,'Compara Matrimonial Estándar y Matrimonial Ejecutiva'),/vista al mar desde segunda fila/);
});
