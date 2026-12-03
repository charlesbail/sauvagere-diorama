/** A .glb import resolves to its URL (webpack asset/resource rule in next.config). */
declare module '*.glb' {
  const url: string
  export default url
}
