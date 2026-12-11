import styles from './peer-list-loading.module.css';

export default function PeerListLoading() {
  return (
    <div className={styles.placeholder} role='status'>
      Connecting to peers…
      <span className={styles.lines} aria-hidden='true' />
    </div>
  );
}
