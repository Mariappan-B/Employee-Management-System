import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldOff } from 'lucide-react';

export default function Forbidden() {
  return (
    <div className="empty-large panel forbidden-panel">
      <div className="empty-icon"><ShieldOff size={25} /></div>
      <h3>You don't have access to this page</h3>
      <p>Your account role does not permit this area. If you believe this is a mistake, contact an administrator.</p>
      <Link className="button button-primary" to="/"><ArrowLeft size={16} /> Back to dashboard</Link>
    </div>
  );
}
