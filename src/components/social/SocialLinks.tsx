import Link from 'next/link';
import {FolderHeart,Users,Palette} from 'lucide-react';
import {socialEnabled} from '@/lib/social';
export function SocialLinks(){if(!socialEnabled)return null;return <nav aria-label="创作互动" className="my-5 flex flex-wrap gap-3">{[{href:'/collections',label:'公开收藏夹',icon:FolderHeart},{href:'/events',label:'OC 共创活动',icon:Palette},{href:'/profile/following',label:'关注的画师',icon:Users}].map(({href,label,icon:Icon})=><Link key={href} href={href} className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-line bg-white px-5 text-sm font-bold text-purple"><Icon size={16}/>{label}</Link>)}</nav>;}
