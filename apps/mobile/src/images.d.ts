// Metro turns an imported picture into an asset id that <Image source> takes.
declare module '*.jpg' {
  const asset: number;
  export default asset;
}

declare module '*.png' {
  const asset: number;
  export default asset;
}

// A bundled clip is an asset id too, which the video player takes as its source.
declare module '*.mp4' {
  const asset: number;
  export default asset;
}
