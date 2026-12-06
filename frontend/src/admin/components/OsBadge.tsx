import { Server } from 'lucide-react';
import {
  siAlmalinux,
  siAlpinelinux,
  siApple,
  siArchlinux,
  siCentos,
  siDebian,
  siFedora,
  siFreebsd,
  siKalilinux,
  siLinux,
  siLinuxmint,
  siNixos,
  siOpensuse,
  siOpenwrt,
  siProxmox,
  siRaspberrypi,
  siRedhat,
  siRockylinux,
  siSynology,
  siUbuntu,
  siUnraid,
  siVoidlinux,
  type SimpleIcon,
} from 'simple-icons';
import type { GlyphSize } from '../../components/ui/GlyphTile';
import { GlyphTile } from '../../components/ui/GlyphTile';
import { SimpleMark } from '../notifications/ProviderLogo';
import type { Tone } from '../../types/tone';

/**
 * A host's operating system, as the distribution's own mark on a white tile.
 *
 * Logos rather than lettered badges: an Ubuntu box and a Debian box differ
 * before their names are read, and a fleet table is scanned far more often
 * than it is read. Windows is not in simple-icons, so it gets its four panes
 * drawn here; anything unrecognised falls back to a plain server glyph.
 *
 * 以白色方块上的发行版标志代替字母徽章：在读名称之前即可区分 Ubuntu 与 Debian，
 * 而机器列表更多用于快速浏览。simple-icons 不含 Windows 标志，因此在此绘制四格图形；
 * 未识别系统回退到普通服务器图标。
 */
const OS_MARKS: Array<{ test: RegExp; icon: SimpleIcon | 'windows' | 'armbian' }> = [
  { test: /ubuntu/i, icon: siUbuntu },
  { test: /armbian/i, icon: 'armbian' },
  { test: /debian/i, icon: siDebian },
  { test: /centos/i, icon: siCentos },
  { test: /rocky/i, icon: siRockylinux },
  { test: /alma/i, icon: siAlmalinux },
  { test: /alpine/i, icon: siAlpinelinux },
  { test: /arch/i, icon: siArchlinux },
  { test: /fedora/i, icon: siFedora },
  { test: /red ?hat|rhel/i, icon: siRedhat },
  { test: /suse/i, icon: siOpensuse },
  { test: /windows/i, icon: 'windows' },
  { test: /mac|darwin|os x/i, icon: siApple },
  { test: /freebsd/i, icon: siFreebsd },
  { test: /openwrt/i, icon: siOpenwrt },
  // These must precede the generic /linux/ match, or their names never reach them.
  // 这些匹配必须排在通用 /linux/ 之前，否则永远轮不到它们。
  { test: /linux ?mint|\bmint\b/i, icon: siLinuxmint },
  { test: /proxmox|\bpve\b/i, icon: siProxmox },
  { test: /nixos/i, icon: siNixos },
  { test: /raspbian|raspberry/i, icon: siRaspberrypi },
  { test: /kali/i, icon: siKalilinux },
  { test: /void/i, icon: siVoidlinux },
  { test: /synology|\bdsm\b/i, icon: siSynology },
  { test: /unraid/i, icon: siUnraid },
  { test: /linux/i, icon: siLinux },
];

const SIZE: Record<'sm' | 'md' | 'lg', GlyphSize> = { sm: 'sm', md: 'md', lg: 'lg' };
const PX: Record<'sm' | 'md' | 'lg', number> = { sm: 15, md: 17, lg: 21 };

function WindowsMark({ px }: { px: number }) {
  return (
    <svg viewBox="0 0 24 24" width={px} height={px} role="img" aria-label="Windows">
      <path fill="#0078D4" d="M3 5.1 10.4 4v7.2H3zM11.4 3.9 21 2.5v8.7h-9.6zM3 12.3h7.4v7.2L3 18.4zM11.4 12.3H21v8.8l-9.6-1.4z" />
    </svg>
  );
}

/** Armbian's mark is not in simple-icons; its flame-leaning emblem in coral red. / simple-icons 不含 Armbian 标志；此处绘制其珊瑚红色的徽标。 */
function ArmbianMark({ px }: { px: number }) {
  return (
    <svg viewBox="0 0 24 24" width={px} height={px} role="img" aria-label="Armbian">
      <path fill="#D83A2E" d="M12 2.2c.5 2.6 1.7 4.6 3.2 6.3 1.2 1.4 2.6 2.7 3.5 4.4.9 1.8 1.2 3.9.5 5.8-.8 2.1-2.7 3.6-4.9 4.2.8-1 1.2-2.3 1-3.6-.2-1.5-1.1-2.7-2.2-3.7-.4 1.3-1.2 2.4-2.3 3.2-1 .8-1.9 1.7-2.3 2.9-.3 1-.2 2 .3 2.9-2.7-.9-4.9-3.2-5.6-6-.6-2.4 0-4.9 1.4-6.9 1-1.5 2.4-2.6 3.5-4C9.9 6 10.9 4.2 12 2.2z" />
    </svg>
  );
}

function OsMark({ os, px }: { os: string | null; px: number }) {
  const hit = os ? OS_MARKS.find((entry) => entry.test.test(os)) : undefined;
  if (!hit) return <Server size={Math.round(px * 0.9)} />;
  if (hit.icon === 'windows') return <WindowsMark px={px} />;
  if (hit.icon === 'armbian') return <ArmbianMark px={px} />;
  return <SimpleMark icon={hit.icon} px={px} />;
}

export function OsBadge({
  os,
  size = 'md',
  className,
  badge,
}: {
  os: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  /** A status light on the tile's corner, as GlyphTile draws it. / 方块角落的状态灯，由 GlyphTile 绘制。 */
  badge?: Tone | 'maintenance';
}) {
  return (
    <GlyphTile size={SIZE[size]} className={className} badge={badge}>
      <OsMark os={os} px={PX[size]} />
    </GlyphTile>
  );
}

/** Bare OS mark without the tile frame, for dense rows aligned beside flags. / 无方框底板的系统图标，用于与国旗对齐的紧凑行。 */
export function OsGlyph({ os, size = 14 }: { os: string | null; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center text-[var(--polaris-ink-3)]"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <OsMark os={os} px={size} />
    </span>
  );
}
