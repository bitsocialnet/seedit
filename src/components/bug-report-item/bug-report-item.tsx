import { createContext, useContext, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type BugReportModal from './bug-report-modal';
import styles from './bug-report-item.module.css';

const OpenReport = createContext<(() => void) | undefined>(undefined);
const loadReport = () => import('./bug-report-modal');

// Render outside the list and drawer. The modern dialog still inherits the
// shell's tokens and remains open if the drawer unmounts on a resize.
export const BugReportProvider = ({ children, modern = false }: { children: ReactNode; modern?: boolean }) => {
  const { t } = useTranslation();
  const [Modal, setModal] = useState<typeof BugReportModal>();
  const open = () => {
    void loadReport().then(
      ({ default: Report }) => setModal(() => Report),
      () => window.alert(t('report_bug_load_error')),
    );
  };
  return (
    <OpenReport.Provider value={open}>
      {children}
      {Modal && <Modal modern={modern} onClose={() => setModal(undefined)} />}
    </OpenReport.Provider>
  );
};

const BugReportItem = () => {
  const { t } = useTranslation();
  const open = useContext(OpenReport);
  return (
    <li>
      <button type='button' className={styles.action} aria-haspopup='dialog' onClick={open}>
        {t('report_a_bug')}
      </button>
    </li>
  );
};
export default BugReportItem;
