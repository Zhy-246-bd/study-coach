/** @type {import('next').NextConfig} */
const nextConfig = {
  // 让 Next 不要打包 libsql 的原生模块，交给 Node 直接 require，
  // 否则 Vercel 的函数产物里会缺二进制文件
  serverExternalPackages: ['@libsql/client'],
};

export default nextConfig;
