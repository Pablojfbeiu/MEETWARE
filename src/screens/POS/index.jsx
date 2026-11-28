import usePosStore from '../../stores/posStore'
import OpenRegister from './OpenRegister'
import Sell from './Sell'

// Sin caja seleccionada → apertura. Con caja → pantalla de venta.
export default function POS({ navigate }) {
  const session = usePosStore(s => s.session)
  return session ? <Sell navigate={navigate} /> : <OpenRegister />
}
