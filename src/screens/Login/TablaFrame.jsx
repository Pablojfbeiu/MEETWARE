import { useEffect, useRef } from 'react'
import { signOut } from '../../utils/session'

// La tabla es la misma página que se abre desde otra computadora o tablet, dentro de un marco:
// no tiene acceso a las funciones de caja. Al pulsar "Salir" avisa y se regresa a la entrada.
export default function TablaFrame({ url }) {
  const frame = useRef(null)

  useEffect(() => {
    const onMessage = (e) => {
      if (e.data === 'meetware:salir' && e.source === frame.current?.contentWindow) signOut()
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  return <iframe ref={frame} src={url} title="Tabla"
    onLoad={() => frame.current?.contentWindow?.focus()} // el buscador queda listo para teclear
    className="block w-full h-screen border-0" />
}
