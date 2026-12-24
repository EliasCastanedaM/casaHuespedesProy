export default function RateNotice({ onDark = false }) {
  return (
    <small className={`mt-2 block text-xs leading-relaxed ${onDark ? "text-white" : "text-gray-600"}`}>
      Los precios son referenciales y pueden variar en temporada alta. Confirma la tarifa para tus fechas con el hospedaje.
    </small>
  );
}
