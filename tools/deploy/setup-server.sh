#!/usr/bin/env bash
# 在服务器上执行：装 Node 22（国内镜像）+ pm2 + swap
set -euo pipefail

MIRROR="https://npmmirror.com/mirrors/node"

echo "==> 安装基础工具"
apt-get update -y
apt-get install -y curl xz-utils tar unzip ca-certificates

if command -v node >/dev/null 2>&1; then
  echo "==> 已安装 Node：$(node -v)，跳过"
else
  echo "==> 下载 Node 22（npmmirror 镜像）"
  cd /tmp
  FILE=$(curl -fsSL "$MIRROR/latest-v22.x/SHASUMS256.txt" | grep 'linux-x64.tar.xz' | head -1 | awk '{print $2}')
  echo "    文件：$FILE"
  curl -fsSL "$MIRROR/latest-v22.x/$FILE" -o /tmp/node.tar.xz
  tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1
  ln -sf /usr/local/bin/node /usr/bin/node
  ln -sf /usr/local/bin/npm /usr/bin/npm
  rm -f /tmp/node.tar.xz
  echo "==> Node 安装完成：$(node -v)"
fi

echo "==> 配置 npm 国内镜像"
npm config set registry https://registry.npmmirror.com

echo "==> 安装 pm2"
npm install -g pm2

# 2G 内存构建 Next 可能不够，加 swap
if [ ! -f /swapfile ]; then
  echo "==> 添加 2G swap"
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
else
  echo "==> swap 已存在，跳过"
fi

echo ""
echo "=========================================="
echo " 环境准备完成"
echo "   Node: $(node -v)"
echo "   npm : $(npm -v)"
echo "   pm2 : $(pm2 -v 2>/dev/null || echo '已安装')"
echo ""
echo " 下一步："
echo "   cd /root && tar -xzf study-coach-app.tar.gz && cd study-coach-app"
echo "   npm install && npm run build"
echo "   pm2 start npm --name study-coach -- start"
echo "   pm2 save && pm2 startup"
echo "=========================================="
