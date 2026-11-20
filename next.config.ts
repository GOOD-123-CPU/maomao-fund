import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_BUILD_DIR ?? '.next',
  output: "standalone",
  serverExternalPackages: ['pdf-parse','pdfjs-dist'],
  outputFileTracingIncludes: {
    '/api/filings': [
      'node_modules/pdfjs-dist/package.json',
      'node_modules/pdfjs-dist/legacy/build/pdf.mjs',
      'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
      'node_modules/pdfjs-dist/cmaps/*.bcmap',
    ],
  },
  // 裁剪 standalone 产物中的运行时死重（部署包 209MB -> 约 118MB）：
  // - typescript：仅构建期使用，运行时无任何引用
  // - sharp musl 变体：FC 运行环境为 debian(glibc)，musl 二进制不会被加载
  // - prisma wasm 引擎：node 运行时只加载 runtime/library.js + debian .so.node，
  //   *.wasm-base64.*（postgres/mysql/sqlserver/cockroachdb/sqlite 全家桶）仅 edge/wasm 入口使用
  outputFileTracingExcludes: {
    '*': [
      'node_modules/typescript/**',
      'node_modules/@img/sharp-linuxmusl-*/**',
      'node_modules/@img/sharp-libvips-linuxmusl-*/**',
      'node_modules/@prisma/client/runtime/*.wasm-base64.*',
      'node_modules/@prisma/client/runtime/*-base64.*',
    ],
  },
  /* config options here */
  typescript: {
    tsconfigPath: 'tsconfig.app-check.json',
    ignoreBuildErrors: false,
  },
  reactStrictMode: false,
};

export default nextConfig;
