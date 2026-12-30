import { lazy } from 'react';
import LoadError from './load-error';

const DirectMessages = import.meta.env.VITE_EXPERIMENTAL_NATIVE_DMS === 'true' ? lazy(() => import('./direct-messages').catch(() => ({ default: LoadError }))) : null;
export default DirectMessages;
