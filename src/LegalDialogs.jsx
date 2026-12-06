import { useEffect, useState } from "react";
import { Button, Input } from "./ui.jsx";

function keepInputVisible(event) {
  const input = event.currentTarget;
  window.setTimeout(() => {
    input.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, 250);
}

export function AgeGate({ country, onAccept, onOpenPolicy }) {
  const [countryOverride, setCountryOverride] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [denied, setDenied] = useState(false);
  const countryName = countryOverride ?? country?.name ?? "";

  return (
    <div className="age-gate-backdrop" style={{ backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)" }}>
      <section
        className="age-gate-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="age-gate-title"
        aria-describedby="age-gate-description"
      >
        <div className="age-gate-mark" aria-hidden="true">
          <img
            className="age-gate-logo"
            src="/favicon.svg?v=asterisk"
            alt=""
            width="64"
            height="64"
          />
        </div>
        {denied ? (
          <>
            <p className="legal-eyebrow">AGE REQUIREMENT</p>
            <h1 id="age-gate-title">You can’t enter yet.</h1>
            <p id="age-gate-description">
              ChatRepos is only for people who are at least 18 and have reached the age of
              majority where they live.
            </p>
          </>
        ) : (
          <>
            <p className="legal-eyebrow">BEFORE YOU CONTINUE</p>
            <h1 id="age-gate-title">A quick age check.</h1>
            <p id="age-gate-description">
              ChatRepos is for adults. You must be at least 18, or meet the age of majority in
              {` ${countryName || "your country or territory"}`} if it is higher.
            </p>
            <label className="age-country-label" htmlFor="visitor-country">
              Country or territory
            </label>
            <Input
              id="visitor-country"
              aria-label="Country or territory"
              autoComplete="country-name"
              className="age-country-input"
              placeholder="Enter your country"
              value={countryName}
              variant="secondary"
              onFocus={keepInputVisible}
              onChange={(event) => setCountryOverride(event.target.value)}
            />
            <label className="age-confirmation">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              <span>
                I confirm that I am at least 18 and meet the age of majority where I live.
              </span>
            </label>
            <div className="age-gate-actions">
              <Button
                className="age-continue-button"
                isDisabled={!confirmed || !countryName.trim()}
                onPress={onAccept}
              >
                Continue
              </Button>
              <Button
                className="age-decline-button"
                variant="ghost"
                onPress={() => setDenied(true)}
              >
                I don’t meet it
              </Button>
            </div>
            <p className="age-gate-links">
              Country detection can be inaccurate. Correct it above if needed; this
              self-confirmation does not verify your identity or age.{" "}
              By continuing, you acknowledge our{" "}
              <button type="button" onClick={() => onOpenPolicy("terms")}>Terms</button> and{" "}
              <button type="button" onClick={() => onOpenPolicy("privacy")}>Privacy Policy</button>.
            </p>
          </>
        )}
      </section>
    </div>
  );
}

export function LegalDocumentDialog({ document, onClose }) {
  useEffect(() => {
    if (!document) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [document, onClose]);

  if (!document) return null;

  const isPrivacy = document === "privacy";
  return (
    <div className="legal-dialog-backdrop" onMouseDown={onClose} style={{ backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)" }}>
      <section
        className="legal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-dialog-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="legal-dialog-header">
          <div>
            <p className="legal-eyebrow">DRAFT FOR REVIEW: SOME LEGAL DETAILS ARE NOT PUBLISHED</p>
            <h2 id="legal-dialog-title">{isPrivacy ? "Privacy Policy" : "Terms of Service"}</h2>
          </div>
          <Button
            aria-label="Close legal document"
            className="legal-close-button"
            variant="ghost"
            onPress={onClose}
          >
            ×
          </Button>
        </header>

        <div className="legal-document-content">
          {isPrivacy ? (
            <>
              <h3>Information used to run chats</h3>
              <p>
                ChatRepos does not require an account. It uses a browser-stored session
                identifier and age-confirmation flag, as well as room names and codes,
                participant identifiers, connection times, messages, photos, and voice notes
                people send. The age flag remains in this browser until its site data is
                cleared. Cloudflare may provide country-level location for the age confirmation;
                the app does not request precise location for that check. While a tab is open,
                the site stores a short-lived presence timestamp so it can show an approximate
                count of people online.
              </p>
              <h3>Storage and service providers</h3>
              <p>
                Chat and room records are stored in Turso. The site and its server functions
                are hosted by Cloudflare. Site operators with database access can access stored
                records. This notice covers those providers; deployment-level analytics,
                cookies, or additional services are not specified here.
              </p>
              <h3>Retention and deletion</h3>
              <p>
                When a random chat ends, or the last member leaves a group or an admin closes it,
                room-linked records, including messages, photos, voice notes, room details,
                membership, join requests, and activity events, are deleted from the live
                database. Provider-managed backups, operational logs, and browser data may have
                separate retention; this deletion does not guarantee their immediate removal.
              </p>
              <h3>Your choices and privacy requests</h3>
              <p>
                You can end a chat, which triggers deletion of its room-linked records from the
                live database as described above. ChatRepos does not currently publish a
                dedicated privacy contact channel or explain jurisdiction-specific request and
                complaint procedures. Avoid sending sensitive personal information in chat.
              </p>
            </>
          ) : (
            <>
              <p>
                These draft terms describe basic rules for using ChatRepos. The service does
                not currently publish its legal operator, support contact, governing law, or
                dispute process, so this is not a complete legal agreement.
              </p>
              <h3>Eligibility</h3>
              <p>
                You may use ChatRepos only if you are at least 18 and have reached any higher
                age of majority required where you live. The age prompt is a self-confirmation,
                not identity or age verification.
              </p>
              <h3>Acceptable use</h3>
              <p>
                Do not use the service to threaten, harass, impersonate, exploit, or share
                unlawful content, or to violate another person’s rights. Do not attempt to
                disrupt the service or access another person’s chats without permission.
              </p>
              <h3>Chats and availability</h3>
              <p>
                You can leave a conversation at any time. Room-linked records are deleted from
                the live database when a random chat ends, the final group member leaves, or an
                admin closes the room. Provider-managed backups and logs may have separate
                retention. Group-room admins can close a room. The service may be unavailable
                or changed without notice.
              </p>
              <h3>Legal information</h3>
              <p>
                These terms do not specify governing law, dispute procedures, or liability
                limits. Your non-waivable rights under applicable law are not affected.
                Review by a qualified lawyer is needed before relying on these terms.
              </p>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
