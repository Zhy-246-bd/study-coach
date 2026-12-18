import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const nextConfig = {
  // libsql 带原生二进制，交给 Node 直接 require，不要让 Next 打包
  serverExternalPackages: ['@libsql/client', 'adm-zip'],
};

export default nextConfig;