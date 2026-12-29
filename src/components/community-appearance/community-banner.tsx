import { useState } from 'react';
import { useBlock } from '@bitsocial/bitsocial-react-hooks';
import type { useCommunityAppearance } from '../../hooks/use-community-appearance';
import useDirectoryBlock from '../../hooks/use-directory-block';
import type { SeeditDirectoryCode } from '../../lib/utils/directory-codes';
import styles from './community-banner.module.css';

type Appearance = NonNullable<ReturnType<typeof useCommunityAppearance>>;

const Decoration = ({ src, className }: { src: string; className: string }) => {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img className={className} alt='' crossOrigin='anonymous' referrerPolicy='no-referrer' loading='lazy' decoding='async' src={src} onError={() => setFailed(true)} />
  );
};

export const CommunityBanner = ({ appearance }: { appearance?: Appearance }) => {
  if (!appearance || (!appearance.banner && !appearance.background)) return null;
  const { banner, background } = appearance;
  return (
    <div className={styles.art} aria-hidden='true'>
      {background && <Decoration key={`background-${background}`} src={background} className={styles.background} />}
      {banner && <Decoration key={`banner-${banner}`} src={banner} className={styles.banner} />}
    </div>
  );
};

interface ClassicBannerProps {
  appearance: Appearance;
  address: string;
  directoryCode?: SeeditDirectoryCode;
  title: string;
}

export const ClassicCommunityBanner = ({ appearance, address, directoryCode, title }: ClassicBannerProps) => {
  const { blocked } = useBlock({ address });
  const directory = useDirectoryBlock(directoryCode, address);
  if (blocked || directory.blocked) return null;
  return (
    <div className={styles.classic}>
      {(appearance.banner || appearance.background) && (
        <div className={styles.imageRow}>
          <CommunityBanner appearance={appearance} />
        </div>
      )}
      {(appearance.title || appearance.icon) && (
        <h1 className={styles.title} style={appearance.title}>
          {appearance.icon && <Decoration key={appearance.icon} src={appearance.icon} className={styles.icon} />}
          {title}
        </h1>
      )}
    </div>
  );
};
