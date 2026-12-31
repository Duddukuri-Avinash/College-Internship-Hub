/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  serverExternalPackages: ['mssql', 'msnodesqlv8', 'tesseract.js', 'pdfjs-dist', '@napi-rs/canvas'],
  images: {
    unoptimized: true,
  },
}

export default nextConfig
