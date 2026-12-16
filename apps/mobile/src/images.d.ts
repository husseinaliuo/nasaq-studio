// Metro turns an imported picture into an asset id that <Image source> takes.
declare module '*.jpg' {
  const asset: number;
  export default asset;
}
