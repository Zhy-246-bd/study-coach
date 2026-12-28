import { redirect } from 'next/navigation';

/**
 * 学习动态现在放在搭子页里，和搭子列表在一起。
 * 保留这个路径做重定向，免得旧链接或收藏夹失效。
 */
export default function MomentsPage() {
  redirect('/me/buddies');
}