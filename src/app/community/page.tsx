import { SocialLinks } from "@/components/social/SocialLinks";
import { CommunityBoard } from '@/components/community/CommunityBoard';
export const metadata = { title: '社区 · WEIMING' };
export default function CommunityPage() { return <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6"><SocialLinks /><CommunityBoard /></div>; }
