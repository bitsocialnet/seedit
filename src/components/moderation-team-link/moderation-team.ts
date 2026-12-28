import type { Role } from '@bitsocial/bitsocial-react-hooks';
import { isModeratorRole } from '../../lib/utils/post-utils';

export const MODERATOR_PREVIEW_SIZE = 10;

export const getModerationTeam = (roles?: Record<string, Role>) => Object.entries(roles ?? {}).filter(([address, entry]) => address && isModeratorRole(entry?.role));
