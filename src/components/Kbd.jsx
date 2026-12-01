// Tecla del atajo dentro de un botón. En pantallas táctiles sin mouse no se muestra.
export default function Kbd({ children }) {
  return (
    <kbd className="hidden [@media(pointer:fine)]:inline-block ml-2 px-1.5 py-0.5 rounded border border-current opacity-70 text-[11px] leading-none font-sans font-semibold whitespace-nowrap align-middle">
      {children}
    </kbd>
  )
}
