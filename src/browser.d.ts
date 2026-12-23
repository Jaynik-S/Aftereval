declare module '*.txt' {
  const text: string
  export default text
}

interface Window {
  readonly navigation?: EventTarget
}
