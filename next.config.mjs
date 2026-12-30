/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  cleanDistDir: false,
  // 动态页（全站 force-dynamic）的客户端路由缓存保留 120s，
  // 重复点击/前进后退直接复用，不再每次发起 RSC 请求、也不频繁弹出 loading。
  experimental: {
    staleTimes: { dynamic: 120, static: 300 },
  },
  // Next 16 默认只放行 localhost 访问 dev 资源（HMR / _next 静态资源）。
  // 用 127.0.0.1 或局域网 IP 打开时 HMR 会被拦，导致 React 不 hydrate、全站按钮失效。
  // 只写 hostname，不带协议和端口；* 匹配一段，故 172.20.*.* 覆盖同网段任意 IP。
  allowedDevOrigins: ['127.0.0.1', '172.20.*.*'],
};

export default nextConfig;
