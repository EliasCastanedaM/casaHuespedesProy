
export const SOURCES = ['presencial','booking','airbnb','web','whatsapp','instagram','facebook','otro'];
const fail = message => { throw Object.assign(new Error(message), {statusCode:400}); };
const clean = (value,max) => typeof value === 'string' ? value.trim().slice(0,max) : '';
export function manualInput(body={}) {
 const source=body.source, name=clean(body.full_name,160), phone=clean(body.phone,40)||null;
 const room_id=Number(body.room_id), adults=Number(body.adults), children=Number(body.children??0);
 const child_ages=body.child_ages??[];
 const key=String(body.request_id??'');
 const amount=Number(body.total_amount), received=Number(body.received??0);
 if (!SOURCES.includes(source)||!name||!Number.isSafeInteger(room_id)||room_id<1) fail('Completa el origen, huésped y habitación.');
 if (!Number.isInteger(adults)||adults<1||!Number.isInteger(children)||children<0||adults+children>30||!Array.isArray(child_ages)||child_ages.length!==children||child_ages.some(a=>!Number.isInteger(a)||a<0||a>17)) fail('Revisa la cantidad y edades de los huéspedes.');
 if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) fail('Identificador de solicitud inválido.');
 if (body.total_amount===''||body.total_amount==null||!Number.isFinite(amount)||amount<=0||amount>1000000||!Number.isFinite(received)||received<0||received>amount) fail('Revisa los importes.');
 const interest_id=body.interest_id==null||body.interest_id===''?null:String(body.interest_id);
 if(interest_id!==null&&!/^[1-9][0-9]{0,17}$/.test(interest_id))fail('Solicitud inválida.');
 const method=clean(body.payment_method,50)||null;
 if(received>0&&!method)fail('Indica cómo se recibió el pago.');
 return {interest_id,source,full_name:name,phone,room_id,adults,children,child_ages,young_children_share_bed:body.young_children_share_bed===true,family_bed_arrangement_confirmed:body.family_bed_arrangement_confirmed===true,request_id:key,total_amount:Math.round(amount*100)/100,received:Math.round(received*100)/100,payment_method:method,check_in:body.check_in,check_out:body.check_out,external_reference:clean(body.external_reference,120)||null,special_requests:clean(body.special_requests,500)||null};
}
