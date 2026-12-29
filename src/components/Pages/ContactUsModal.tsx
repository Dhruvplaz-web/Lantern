import React, { useState } from 'react';
import { X, Mail, Phone, Send, ExternalLink } from 'lucide-react';
import { getSiteConfig } from '../../config/site';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

const TOPICS: Record<string, string> = {
  civic_feedback: 'Street lighting / infrastructure feedback',
  safe_haven: 'Suggest a safe haven (open late, staffed place)',
  volunteer: 'Volunteering',
  technical: 'Bug report or data problem',
  accessibility: 'Accessibility problem'
};

/**
 * Contact page. There is no server-side inbox: the form opens the visitor's own email app
 * addressed to the configured contact email (VITE_CONTACT_EMAIL). Without one, it points to
 * the project's public GitHub issues. Nothing is claimed to be "logged" or "dispatched".
 */
export const ContactUsModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const [topic, setTopic] = useState('civic_feedback');
  const [message, setMessage] = useState('');
  const { contactEmail, issuesUrl } = getSiteConfig();

  if (!isOpen) return null;

  const mailtoHref = contactEmail
    ? `mailto:${contactEmail}?subject=${encodeURIComponent(`[Surakshit Path] ${TOPICS[topic]}`)}&body=${encodeURIComponent(message)}`
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-title"
      style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(5, 7, 10, 0.85)', backdropFilter: 'blur(8px)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{ width: '100%', maxWidth: '620px', maxHeight: '88vh', overflowY: 'auto', backgroundColor: 'var(--surface-card)', border: '1px solid var(--border-subtle)', borderRadius: '12px' }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'var(--surface-elevated)' }}>
          <h2 id="contact-title" style={{ fontSize: '15px', fontWeight: 700, margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Mail size={16} color="var(--haven-blue)" /> Contact Surakshit Path
          </h2>
          <button onClick={onClose} aria-label="Close contact page" className="btn-civic" style={{ padding: '6px' }}>
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '13px', color: 'var(--text-secondary)' }}>
          <div role="note" style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.35)', color: '#fecaca', fontSize: '12px', lineHeight: 1.5 }}>
            <strong style={{ color: '#fff' }}>Emergency?</strong> Surakshit Path cannot dispatch help. Call{' '}
            <a href="tel:112" style={{ color: '#fff', fontWeight: 800 }}>112</a> (national emergency) or{' '}
            <a href="tel:1091" style={{ color: '#fff', fontWeight: 800 }}>1091</a> (women helpline).
          </div>

          {mailtoHref ? (
            <form
              onSubmit={(e) => { e.preventDefault(); window.location.href = mailtoHref; }}
              style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
            >
              <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                Topic
                <select value={topic} onChange={(e) => setTopic(e.target.value)} style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '6px', backgroundColor: 'var(--surface-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}>
                  {Object.entries(TOPICS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </label>
              <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                Message
                <textarea
                  required
                  rows={5}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Where is it, what happened, and how can we reach you?"
                  style={{ display: 'block', width: '100%', marginTop: '4px', padding: '8px', borderRadius: '6px', backgroundColor: 'var(--surface-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', resize: 'vertical', boxSizing: 'border-box' }}
                />
              </label>
              <button type="submit" className="btn-civic btn-primary-amber" style={{ alignSelf: 'flex-start', padding: '9px 14px', fontSize: '12px' }}>
                <Send size={13} /> Open in my email app
              </button>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                This opens your own email app addressed to {contactEmail}. Nothing is sent until you press send there.
              </div>
            </form>
          ) : (
            <div data-testid="contact-no-email" style={{ lineHeight: 1.5 }}>
              A contact email has not been set up for this deployment yet. You can report problems or suggestions on the
              project&apos;s GitHub page; please note that issues there are <strong>public</strong>, so do not include
              personal details or exact home locations.
              <div style={{ marginTop: '10px' }}>
                <a href={issuesUrl} target="_blank" rel="noopener noreferrer" className="btn-civic" style={{ padding: '8px 12px', fontSize: '12px', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <ExternalLink size={13} /> Open GitHub issues
                </a>
              </div>
            </div>
          )}

          <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Phone size={12} /> Reporting a dark street or hazard? Use <strong>Safety Tools → Report Hazard</strong> so other users can see it.
          </div>
        </div>
      </div>
    </div>
  );
};

export default ContactUsModal;
