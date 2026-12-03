import React, { useMemo, useRef, useState } from 'react';
import { apiFetch, API_BASE_URL } from './api';

const EMPTY_EDUCATION = () => ({ institution: '', degree: '', date_range: '', details: '' });
const EMPTY_EXPERIENCE = () => ({ title: '', company: '', date_range: '', details: '' });
const EMPTY_INVOLVEMENT = () => ({ title: '', date_range: '', details: '' });
const EMPTY_PROJECT = () => ({ title: '', details: '' });
const EMPTY_REFERENCE = () => ({ name: '', role: '', email: '', phone: '' });

const GRAPHIC_RESUME_CARDS = [
  { name: 'IMAN MIKHAIL', role: 'IT & Graphic Design', tag: 'ATS 94%', accent: true, cols: 2 },
  { name: 'SARAH CHEN', role: 'Full-Stack Engineer', tag: 'ATS 91%', accent: false, cols: 1 },
  { name: 'A. RAHMAN', role: 'Data Analyst', tag: 'ATS 89%', accent: true, cols: 2 },
  { name: 'ELENA ROSTOVA', role: 'Product Designer', tag: 'ATS 92%', accent: false, cols: 2 },
  { name: 'DANIEL LIM', role: 'Cloud Architect', tag: 'ATS 96%', accent: true, cols: 1 },
  { name: 'NURUL AISYAH', role: 'ML Engineer', tag: 'ATS 93%', accent: false, cols: 2 },
  { name: 'MARCUS VANCE', role: 'Security Analyst', tag: 'ATS 90%', accent: true, cols: 1 },
  { name: 'PRIYA NAIR', role: 'Backend Developer', tag: 'ATS 95%', accent: false, cols: 2 },
  { name: 'HAFIZ ZULKIFLI', role: 'DevOps Lead', tag: 'ATS 92%', accent: false, cols: 2 },
  { name: 'CHLOE TAN', role: 'UI/UX Specialist', tag: 'ATS 91%', accent: true, cols: 1 },
  { name: 'KAI HENDERSON', role: 'Systems Engineer', tag: 'ATS 88%', accent: false, cols: 2 },
  { name: 'FARAH NADIA', role: 'Business Analyst', tag: 'ATS 94%', accent: true, cols: 2 },
];

function resizeImageToDataUrl(file, maxSize = 720) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      };
      img.onerror = () => reject(new Error('Could not read the selected image file.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Failed to load image file.'));
    reader.readAsDataURL(file);
  });
}

export default function ResumeBuilder({ userId }) {
  const [showFormModal, setShowFormModal] = useState(false);
  const [showOptional, setShowOptional] = useState(false);

  // Compulsory fields
  const [fullName, setFullName] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [photoName, setPhotoName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [summary, setSummary] = useState('');
  const [educationList, setEducationList] = useState([EMPTY_EDUCATION()]);
  const [experienceList, setExperienceList] = useState([EMPTY_EXPERIENCE()]);

  // Optional fields
  const [linkedin, setLinkedin] = useState('');
  const [hardSkills, setHardSkills] = useState('');
  const [softSkills, setSoftSkills] = useState('');
  const [involvementList, setInvolvementList] = useState([]);
  const [projectList, setProjectList] = useState([]);
  const [languages, setLanguages] = useState('');
  const [certifications, setCertifications] = useState('');
  const [awards, setAwards] = useState('');
  const [referenceList, setReferenceList] = useState([]);

  // Generation & preview state
  const [isGenerating, setIsGenerating] = useState(false);
  const [formError, setFormError] = useState('');
  const [generatedRecord, setGeneratedRecord] = useState(null); // { id, resume_data, photo_data_url, chat_history }

  // Post-generation actions: PDF download & Chatbox
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [showChatbox, setShowChatbox] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [isRevising, setIsRevising] = useState(false);
  const [actionError, setActionError] = useState('');
  const chatEndRef = useRef(null);

  const missingRequired = useMemo(() => {
    const missing = [];
    if (!fullName.trim()) missing.push('Full Name');
    if (!photoDataUrl) missing.push('Picture');
    if (!address.trim()) missing.push('Address');
    if (!phone.trim()) missing.push('Contact Number');
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) missing.push('Valid Email');
    if (!summary.trim()) missing.push('Professional Summary');

    const hasValidEdu = educationList.some(
      (e) => e.institution.trim() && e.degree.trim() && e.date_range.trim()
    );
    if (!hasValidEdu) missing.push('Education (Institution, Degree & Dates)');

    const hasValidExp = experienceList.some(
      (x) => x.title.trim() && x.date_range.trim() && x.details.trim()
    );
    if (!hasValidExp) missing.push('Experience (Role, Dates & Details)');

    return missing;
  }, [fullName, photoDataUrl, address, phone, email, summary, educationList, experienceList]);

  const isFormValid = missingRequired.length === 0;

  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setPhotoDataUrl(dataUrl);
      setPhotoName(file.name);
    } catch (err) {
      setFormError(err.message || 'Could not process image.');
    }
  };

  const updateListItem = (setter, index, field, value) => {
    setter((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
  };

  const removeListItem = (setter, index, minCount = 0) => {
    setter((prev) => (prev.length <= minCount ? prev : prev.filter((_, i) => i !== index)));
  };

  const handleGenerateResume = async (e) => {
    e.preventDefault();
    if (!isFormValid || isGenerating) return;

    setIsGenerating(true);
    setFormError('');
    setActionError('');

    const payload = {
      user_id: userId,
      photo_data_url: photoDataUrl,
      personal_info: {
        full_name: fullName.trim(),
        address: address.trim(),
        phone: phone.trim(),
        email: email.trim(),
        linkedin: linkedin.trim(),
      },
      summary: summary.trim(),
      education: educationList
        .filter((ed) => ed.institution.trim() || ed.degree.trim())
        .map((ed) => ({
          institution: ed.institution.trim(),
          degree: ed.degree.trim(),
          date_range: ed.date_range.trim(),
          details: ed.details.trim(),
        })),
      experience: experienceList
        .filter((ex) => ex.title.trim())
        .map((ex) => ({
          title: ex.title.trim(),
          company: ex.company.trim(),
          date_range: ex.date_range.trim(),
          details: ex.details.trim(),
        })),
      skills: {
        hard_skills: hardSkills.trim(),
        soft_skills: softSkills.trim(),
      },
      involvement: involvementList
        .filter((inv) => inv.title.trim())
        .map((inv) => ({
          title: inv.title.trim(),
          date_range: inv.date_range.trim(),
          details: inv.details.trim(),
        })),
      projects: projectList
        .filter((pr) => pr.title.trim())
        .map((pr) => ({
          title: pr.title.trim(),
          details: pr.details.trim(),
        })),
      awards_certs: {
        languages: languages.trim(),
        certifications: certifications.trim(),
        awards: awards.trim(),
      },
      references: referenceList
        .filter((rf) => rf.name.trim())
        .map((rf) => ({
          name: rf.name.trim(),
          role: rf.role.trim(),
          email: rf.email.trim(),
          phone: rf.phone.trim(),
        })),
    };

    try {
      const res = await apiFetch(`${API_BASE_URL}/api/resume-builder/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.status !== 'success') {
        if (res.status === 404) {
          throw new Error('Resume builder endpoint not found (HTTP 404). Please restart your backend server (python app.py) or redeploy the backend so the new routes are loaded.');
        }
        throw new Error(data?.message || `Failed to generate resume (HTTP ${res.status}).`);
      }
      setGeneratedRecord(data.data);
      setShowFormModal(false);
      setShowChatbox(false);
    } catch (err) {
      setFormError(err.message || 'Unable to generate resume right now.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!generatedRecord?.resume_data || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    setActionError('');
    try {
      const res = await apiFetch(`${API_BASE_URL}/api/resume-builder/pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          resume_id: generatedRecord.id,
          resume_data: generatedRecord.resume_data,
          photo_data_url: generatedRecord.photo_data_url || photoDataUrl,
        }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.message || `PDF export failed (HTTP ${res.status}).`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const rawName = generatedRecord.resume_data?.personal_info?.full_name || 'Resume';
      a.href = url;
      a.download = `${rawName.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Resume'}_Resume.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setActionError(err.message || 'Could not download PDF.');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleReviseSubmit = async (e, quickPrompt = '') => {
    if (e) e.preventDefault();
    const instruction = (quickPrompt || chatInput).trim();
    if (!instruction || isRevising || !generatedRecord?.resume_data) return;

    setIsRevising(true);
    setActionError('');
    if (!quickPrompt) setChatInput('');

    // Optimistically show user message in chat
    const optimisticHistory = [
      ...(generatedRecord.chat_history || []),
      { role: 'user', content: instruction },
    ];
    setGeneratedRecord((prev) => (prev ? { ...prev, chat_history: optimisticHistory } : prev));

    try {
      const res = await apiFetch(`${API_BASE_URL}/api/resume-builder/revise`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          resume_id: generatedRecord.id,
          resume_data: generatedRecord.resume_data,
          photo_data_url: generatedRecord.photo_data_url || photoDataUrl,
          instruction,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.status !== 'success') {
        throw new Error(data?.message || `Revision failed (HTTP ${res.status}).`);
      }
      setGeneratedRecord((prev) => ({
        ...prev,
        ...data.data,
        photo_data_url: data.data?.photo_data_url || prev?.photo_data_url || photoDataUrl,
      }));
      setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      setActionError(err.message || 'Could not apply your revision.');
      setGeneratedRecord((prev) =>
        prev
          ? {
              ...prev,
              chat_history: [
                ...optimisticHistory,
                { role: 'assistant', content: `Unable to update right now: ${err.message}` },
              ],
            }
          : prev
      );
    } finally {
      setIsRevising(false);
    }
  };

  const resume = generatedRecord?.resume_data;
  const activePhoto = generatedRecord?.photo_data_url || photoDataUrl;
  const previewPages = Array.isArray(generatedRecord?.preview_pages) ? generatedRecord.preview_pages : [];

  return (
    <div className="rb-page fade-in-up">
      {/* STATE 1: Graphic Resume Wall Background + Centered Create My Resume Button */}
      {!resume ? (
        <section className="rb-hero-stage" aria-label="Create Resume Showcase">
          {/* Tons of resumes in graphics-style background */}
          <div className="rb-graphics-wall" aria-hidden="true">
            {GRAPHIC_RESUME_CARDS.map((card, idx) => (
              <div
                key={idx}
                className={`rb-graphic-sheet ${card.accent ? 'is-accent' : ''}`}
                style={{ '--card-tilt': `${((idx % 5) - 2) * 2.2}deg` }}
              >
                <div className="rb-gs-top">
                  <div className="rb-gs-head">
                    <div className="rb-gs-name">{card.name}</div>
                    <div className="rb-gs-role">{card.role}</div>
                    <div className="rb-gs-contact-bar" />
                  </div>
                  <div className="rb-gs-avatar" />
                </div>
                <div className="rb-gs-rule" />
                <div className="rb-gs-section-title" />
                <div className="rb-gs-line w-100" />
                <div className="rb-gs-line w-85" />
                <div className="rb-gs-section-title" />
                {card.cols === 2 ? (
                  <div className="rb-gs-cols">
                    <div>
                      <div className="rb-gs-line w-90" />
                      <div className="rb-gs-line w-70" />
                      <div className="rb-gs-line w-85" />
                    </div>
                    <div>
                      <div className="rb-gs-line w-80" />
                      <div className="rb-gs-line w-95" />
                      <div className="rb-gs-line w-65" />
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="rb-gs-line w-95" />
                    <div className="rb-gs-line w-80" />
                    <div className="rb-gs-line w-90" />
                  </>
                )}
                <div className="rb-gs-footer">
                  <span className="rb-gs-badge">{card.tag}</span>
                  <span className="rb-gs-dots">•••</span>
                </div>
              </div>
            ))}
          </div>

          <div className="rb-hero-vignette" />

          {/* Centered CTA Box */}
          <div className="rb-center-cta">
            <div className="rb-eyebrow">
              <span className="live-dot" />
              <span>AI RESUME STUDIO • ATS REFERENCE FORMAT</span>
            </div>
            <h1 className="rb-hero-title">
              Build your <span className="gradient-text">ATS Resume</span> in minutes.
            </h1>
            <p className="rb-hero-desc">
              Enter your essential details and headshot once. We structure everything into the verified academic &amp; corporate resume layout, ready for PDF export and instant AI refinement.
            </p>
            <button
              type="button"
              className="rb-create-btn"
              onClick={() => setShowFormModal(true)}
            >
              <span>Create My Resume</span>
              <span className="btn-arrow-icon">→</span>
            </button>
          </div>
        </section>
      ) : (
        /* STATE 2: Generated Resume Workspace with 2 Main Action Buttons + Live Sheet + Optional AI Chatbox */
        <section className="rb-result-workspace">
          <header className="rb-result-topbar glass-panel">
            <div>
              <p className="workspace-eyebrow" style={{ marginBottom: '6px' }}>GENERATED RESUME • REFERENCE FORMAT</p>
              <h1 className="rb-result-heading">
                <span className="gradient-text">{resume.personal_info?.full_name || 'Your Resume'}</span>
              </h1>
            </div>

            <div className="rb-action-buttons">
              <button
                type="button"
                className="rb-btn-primary"
                onClick={handleDownloadPdf}
                disabled={isDownloadingPdf}
              >
                <span>⬇</span>
                <span>{isDownloadingPdf ? 'Preparing PDF...' : 'Download in PDF'}</span>
              </button>

              <button
                type="button"
                className={`rb-btn-chat ${showChatbox ? 'is-open' : ''}`}
                onClick={() => setShowChatbox((prev) => !prev)}
              >
                <span>💬</span>
                <span>{showChatbox ? 'Hide Fix Chatbox' : 'Fix & Redo Resume'}</span>
              </button>

              <button
                type="button"
                className="rb-btn-secondary"
                onClick={() => setShowFormModal(true)}
                title="Reopen input form"
              >
                Edit Form
              </button>
            </div>
          </header>

          {actionError && <div className="error-banner">{actionError}</div>}

          <div className={`rb-workspace-grid ${showChatbox ? 'with-chat' : ''}`}>
            {/* Crisp A4 Reference-Format Resume Preview (exact PDF page breaks) */}
            <div className="rb-preview-scroll">
              {previewPages.length > 0 ? (
                <div className="rb-pages-stack" aria-label="Generated Resume Pages">
                  {previewPages.map((pageSrc, pIdx) => (
                    <div key={pIdx} className="rb-page-card">
                      <div className="rb-page-label">
                        Page {pIdx + 1} of {previewPages.length}
                      </div>
                      <img
                        src={pageSrc}
                        alt={`Resume Page ${pIdx + 1}`}
                        className="rb-page-img"
                      />
                    </div>
                  ))}
                </div>
              ) : (
              <article className="rb-paper-sheet" aria-label="Generated Resume Preview">
                {/* Header matching Reference PDF */}
                <header className="rb-sheet-header">
                  <div className="rb-sheet-header-left">
                    <h2 className="rb-sheet-name">{resume.personal_info?.full_name}</h2>
                    <div className="rb-sheet-address">{resume.personal_info?.address}</div>
                    <div className="rb-sheet-contact">
                      {resume.personal_info?.email && <span className="rb-u">{resume.personal_info.email}</span>}
                      {resume.personal_info?.phone && <span> | {resume.personal_info.phone}</span>}
                      {resume.personal_info?.linkedin && (
                        <span> | <span className="rb-u">{resume.personal_info.linkedin}</span></span>
                      )}
                    </div>
                  </div>
                  {activePhoto && (
                    <div className="rb-sheet-photo-wrap">
                      <img src={activePhoto} alt="Candidate Portrait" className="rb-sheet-photo" />
                    </div>
                  )}
                </header>

                <div className="rb-sheet-header-rule" />

                {/* PROFESSIONAL SUMMARY */}
                {resume.summary && (
                  <section className="rb-sheet-sec">
                    <h3 className="rb-sheet-sec-title">PROFESSIONAL SUMMARY</h3>
                    <p className="rb-sheet-summary">{resume.summary}</p>
                  </section>
                )}

                {/* EDUCATION */}
                {Array.isArray(resume.education) && resume.education.length > 0 && (
                  <section className="rb-sheet-sec">
                    <h3 className="rb-sheet-sec-title">EDUCATION</h3>
                    {resume.education.map((edu, idx) => (
                      <div key={idx} className="rb-sheet-item">
                        <div className="rb-sheet-item-head">
                          {(edu.institution || '').toUpperCase()}
                          {edu.date_range ? ` (${edu.date_range})` : ''}
                        </div>
                        {edu.degree && <div className="rb-sheet-item-sub">{edu.degree}</div>}
                        {Array.isArray(edu.bullets) && edu.bullets.length > 0 && (
                          <ul className="rb-sheet-bullets">
                            {edu.bullets.map((b, bi) => (
                              <li key={bi}>{b}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </section>
                )}

                {/* EXPERIENCE */}
                {Array.isArray(resume.experience) && resume.experience.length > 0 && (
                  <section className="rb-sheet-sec">
                    <h3 className="rb-sheet-sec-title">EXPERIENCE</h3>
                    {resume.experience.map((exp, idx) => (
                      <div key={idx} className="rb-sheet-item">
                        <div className="rb-sheet-item-head">
                          {exp.title}
                          {exp.company ? ` — ${exp.company}` : ''}
                          {exp.date_range ? ` (${exp.date_range})` : ''}
                        </div>
                        {Array.isArray(exp.bullets) && exp.bullets.length > 0 && (
                          <ul className="rb-sheet-bullets">
                            {exp.bullets.map((b, bi) => (
                              <li key={bi}>{b}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </section>
                )}

                {/* SKILLS */}
                {((resume.skills?.hard_skills?.length > 0) || (resume.skills?.soft_skills?.length > 0)) && (
                  <section className="rb-sheet-sec">
                    <h3 className="rb-sheet-sec-title">SKILLS</h3>
                    <div className="rb-sheet-skills-grid">
                      {resume.skills?.hard_skills?.length > 0 && (
                        <div>
                          <div className="rb-sheet-subcol-title">HARD SKILLS</div>
                          <ul className="rb-sheet-bullets">
                            {resume.skills.hard_skills.map((sk, i) => (
                              <li key={i}>{sk}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {resume.skills?.soft_skills?.length > 0 && (
                        <div>
                          <div className="rb-sheet-subcol-title">SOFT SKILLS</div>
                          <ul className="rb-sheet-bullets">
                            {resume.skills.soft_skills.map((sk, i) => (
                              <li key={i}>{sk}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </section>
                )}

                {/* LEADERSHIP & INVOLVEMENT (Optional) */}
                {Array.isArray(resume.involvement) && resume.involvement.length > 0 && (
                  <section className="rb-sheet-sec">
                    <h3 className="rb-sheet-sec-title">LEADERSHIP &amp; INVOLVEMENT</h3>
                    {resume.involvement.map((inv, idx) => (
                      <div key={idx} className="rb-sheet-item">
                        <div className="rb-sheet-item-head">
                          {inv.title}
                          {inv.date_range ? ` (${inv.date_range})` : ''}
                        </div>
                        {Array.isArray(inv.bullets) && inv.bullets.length > 0 && (
                          <ul className="rb-sheet-bullets">
                            {inv.bullets.map((b, bi) => (
                              <li key={bi}>{b}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </section>
                )}

                {/* TECHNICAL PROJECTS (Optional) */}
                {Array.isArray(resume.projects) && resume.projects.length > 0 && (
                  <section className="rb-sheet-sec">
                    <h3 className="rb-sheet-sec-title">TECHNICAL PROJECTS</h3>
                    {resume.projects.map((pr, idx) => (
                      <div key={idx} className="rb-sheet-item">
                        <div className="rb-sheet-item-head">{pr.title}</div>
                        {Array.isArray(pr.bullets) && pr.bullets.length > 0 && (
                          <ul className="rb-sheet-bullets">
                            {pr.bullets.map((b, bi) => (
                              <li key={bi}>{b}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </section>
                )}

                {/* ADDITIONAL INFORMATION (Optional) */}
                {((resume.additional_info?.languages?.length > 0) ||
                  (resume.additional_info?.certifications?.length > 0) ||
                  (resume.additional_info?.awards?.length > 0)) && (
                  <section className="rb-sheet-sec">
                    <h3 className="rb-sheet-sec-title">ADDITIONAL INFORMATION</h3>
                    <ul className="rb-sheet-bullets">
                      {resume.additional_info.languages?.length > 0 && (
                        <li>
                          <strong>Languages:</strong> {resume.additional_info.languages.join(', ')}
                        </li>
                      )}
                      {resume.additional_info.certifications?.length > 0 && (
                        <li>
                          <strong>Certifications:</strong> {resume.additional_info.certifications.join(', ')}
                        </li>
                      )}
                      {resume.additional_info.awards?.length > 0 && (
                        <li>
                          <strong>Awards:</strong> {resume.additional_info.awards.join(', ')}
                        </li>
                      )}
                    </ul>
                  </section>
                )}

                {/* REFERENCE (Optional) */}
                {Array.isArray(resume.references) && resume.references.length > 0 && (
                  <section className="rb-sheet-sec">
                    <h3 className="rb-sheet-sec-title">REFERENCE</h3>
                    {resume.references.map((ref, idx) => (
                      <div key={idx} className="rb-sheet-ref-row">
                        <div>
                          <div className="rb-sheet-item-head">{(ref.name || '').toUpperCase()}</div>
                          {ref.email && <div>{ref.email}</div>}
                          {ref.phone && <div>{ref.phone}</div>}
                        </div>
                        {ref.role && <div className="rb-sheet-ref-role">{ref.role}</div>}
                      </div>
                    ))}
                  </section>
                )}
              </article>
              )}
            </div>

            {/* AI Fix Chatbox Panel */}
            {showChatbox && (
              <aside className="rb-chatbox glass-panel" aria-label="Resume Fix Chatbox">
                <div className="rb-chat-header">
                  <div>
                    <span className="rb-chat-kicker">AI RESUME EDITOR</span>
                    <h3>Fix &amp; Redo Resume</h3>
                  </div>
                  <button
                    type="button"
                    className="rb-chat-close"
                    onClick={() => setShowChatbox(false)}
                    aria-label="Close chatbox"
                  >
                    ×
                  </button>
                </div>

                <div className="rb-chat-messages custom-scrollbar">
                  {(generatedRecord.chat_history || []).map((msg, i) => (
                    <div key={i} className={`rb-chat-bubble ${msg.role === 'user' ? 'is-user' : 'is-ai'}`}>
                      <span className="rb-chat-sender">{msg.role === 'user' ? 'You' : 'Resume AI'}</span>
                      <p>{msg.content}</p>
                    </div>
                  ))}
                  {isRevising && (
                    <div className="rb-chat-bubble is-ai">
                      <span className="rb-chat-sender">Resume AI</span>
                      <p>Updating your resume…</p>
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>

                <div className="rb-chat-suggestions">
                  {[
                    'Make my summary punchier',
                    'Use stronger action verbs in experience',
                    'Fix grammar and formatting',
                  ].map((s, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className="rb-suggest-chip"
                      disabled={isRevising}
                      onClick={() => handleReviseSubmit(null, s)}
                    >
                      {s}
                    </button>
                  ))}
                </div>

                <form className="rb-chat-form" onSubmit={handleReviseSubmit}>
                  <textarea
                    rows={3}
                    className="rb-chat-input"
                    placeholder="Tell me what to fix or change (e.g. 'Shorten summary to 2 lines' or 'Add Python to Hard Skills')..."
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    disabled={isRevising}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleReviseSubmit(e);
                      }
                    }}
                  />
                  <button
                    type="submit"
                    className="rb-chat-send-btn"
                    disabled={isRevising || !chatInput.trim()}
                  >
                    {isRevising ? 'Redoing Resume...' : 'Redo Resume'}
                  </button>
                </form>
              </aside>
            )}
          </div>
        </section>
      )}

      {/* POP-UP MODAL: Enter Required & Optional Resume Information */}
      {showFormModal && (
        <div className="modal-overlay rb-modal-overlay" onClick={() => setShowFormModal(false)}>
          <div
            className="modal-content glass-panel rb-form-modal fade-in-up"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close"
              onClick={() => setShowFormModal(false)}
              aria-label="Close modal"
            >
              ×
            </button>

            <div className="rb-modal-header">
              <span className="rb-modal-kicker">ATS RESUME BUILDER</span>
              <h2 className="rb-modal-title">Enter Your Resume Details</h2>
              <p className="rb-modal-sub">
                All fields marked <span className="rb-req-star">*</span> are compulsory. Optional sections can be added below.
              </p>
            </div>

            <form className="rb-form" onSubmit={handleGenerateResume}>
              <div className="rb-form-scroll custom-scrollbar">
                {/* COMPULSORY SECTION 1: PERSONAL INFORMATION & PICTURE */}
                <div className="rb-form-section">
                  <div className="rb-sec-heading">
                    <h3>Personal Information &amp; Picture</h3>
                    <span className="rb-req-pill">Compulsory</span>
                  </div>

                  <div className="rb-personal-grid">
                    <div className="rb-photo-upload-box">
                      <label className="rb-field-label">
                        Profile Picture <span className="rb-req-star">*</span>
                      </label>
                      <div className={`rb-photo-preview-frame ${photoDataUrl ? 'has-photo' : ''}`}>
                        {photoDataUrl ? (
                          <img src={photoDataUrl} alt="Uploaded portrait" className="rb-photo-preview-img" />
                        ) : (
                          <div className="rb-photo-placeholder">
                            <span>📷</span>
                            <small>Formal Headshot</small>
                          </div>
                        )}
                      </div>
                      <label className="rb-photo-pick-btn">
                        <input
                          type="file"
                          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                          onChange={handlePhotoChange}
                          hidden
                        />
                        {photoDataUrl ? 'Change Picture' : 'Upload Picture'}
                      </label>
                      {photoName && <span className="rb-photo-filename">{photoName}</span>}
                    </div>

                    <div className="rb-personal-fields">
                      <div className="rb-field">
                        <label className="rb-field-label">
                          Full Name <span className="rb-req-star">*</span>
                        </label>
                        <input
                          type="text"
                          className="modal-input"
                          placeholder="e.g. Muhammad Iman Mikhail Bin Hashbullah"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          required
                        />
                      </div>

                      <div className="rb-field">
                        <label className="rb-field-label">
                          Address <span className="rb-req-star">*</span>
                        </label>
                        <input
                          type="text"
                          className="modal-input"
                          placeholder="e.g. 72400, Jelebu, Negeri Sembilan"
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          required
                        />
                      </div>

                      <div className="rb-two-inputs">
                        <div className="rb-field">
                          <label className="rb-field-label">
                            Contact Number <span className="rb-req-star">*</span>
                          </label>
                          <input
                            type="text"
                            className="modal-input"
                            placeholder="e.g. +601137619453"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            required
                          />
                        </div>

                        <div className="rb-field">
                          <label className="rb-field-label">
                            Email <span className="rb-req-star">*</span>
                          </label>
                          <input
                            type="email"
                            className="modal-input"
                            placeholder="e.g. name@gmail.com"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* COMPULSORY SECTION 2: PROFESSIONAL SUMMARY */}
                <div className="rb-form-section">
                  <div className="rb-sec-heading">
                    <h3>Professional Summary</h3>
                    <span className="rb-req-pill">Compulsory</span>
                  </div>
                  <div className="rb-field">
                    <label className="rb-field-label">
                      Summary Statement <span className="rb-req-star">*</span>
                    </label>
                    <textarea
                      rows={3}
                      className="modal-input modal-textarea"
                      placeholder="Summarize your degree, strengths, technical stack, and career focus..."
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      required
                    />
                  </div>
                </div>

                {/* COMPULSORY SECTION 3: EDUCATION */}
                <div className="rb-form-section">
                  <div className="rb-sec-heading">
                    <h3>Education</h3>
                    <div className="rb-sec-actions">
                      <span className="rb-req-pill">Compulsory</span>
                      <button
                        type="button"
                        className="rb-add-btn"
                        onClick={() => setEducationList((prev) => [...prev, EMPTY_EDUCATION()])}
                      >
                        + Add Education
                      </button>
                    </div>
                  </div>

                  {educationList.map((edu, idx) => (
                    <div key={idx} className="rb-repeat-card">
                      <div className="rb-repeat-head">
                        <span>Education #{idx + 1}</span>
                        {educationList.length > 1 && (
                          <button
                            type="button"
                            className="rb-remove-btn"
                            onClick={() => removeListItem(setEducationList, idx, 1)}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      <div className="rb-two-inputs">
                        <div className="rb-field">
                          <label className="rb-field-label">
                            Institution / University <span className="rb-req-star">*</span>
                          </label>
                          <input
                            type="text"
                            className="modal-input"
                            placeholder="e.g. University Tun Hussein Onn Malaysia"
                            value={edu.institution}
                            onChange={(e) => updateListItem(setEducationList, idx, 'institution', e.target.value)}
                          />
                        </div>
                        <div className="rb-field">
                          <label className="rb-field-label">
                            Date Range <span className="rb-req-star">*</span>
                          </label>
                          <input
                            type="text"
                            className="modal-input"
                            placeholder="e.g. March 2025 - Present"
                            value={edu.date_range}
                            onChange={(e) => updateListItem(setEducationList, idx, 'date_range', e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="rb-field">
                        <label className="rb-field-label">
                          Degree / Qualification <span className="rb-req-star">*</span>
                        </label>
                        <input
                          type="text"
                          className="modal-input"
                          placeholder="e.g. Bachelor of Information Technology with Honors"
                          value={edu.degree}
                          onChange={(e) => updateListItem(setEducationList, idx, 'degree', e.target.value)}
                        />
                      </div>
                      <div className="rb-field">
                        <label className="rb-field-label">CGPA / Highlights (one per line, optional)</label>
                        <textarea
                          rows={2}
                          className="modal-input modal-textarea"
                          placeholder={"Current CGPA : 3.86\nMUET : Band 4"}
                          value={edu.details}
                          onChange={(e) => updateListItem(setEducationList, idx, 'details', e.target.value)}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {/* COMPULSORY SECTION 4: EXPERIENCE */}
                <div className="rb-form-section">
                  <div className="rb-sec-heading">
                    <h3>Experience</h3>
                    <div className="rb-sec-actions">
                      <span className="rb-req-pill">Compulsory</span>
                      <button
                        type="button"
                        className="rb-add-btn"
                        onClick={() => setExperienceList((prev) => [...prev, EMPTY_EXPERIENCE()])}
                      >
                        + Add Experience
                      </button>
                    </div>
                  </div>

                  {experienceList.map((exp, idx) => (
                    <div key={idx} className="rb-repeat-card">
                      <div className="rb-repeat-head">
                        <span>Experience #{idx + 1}</span>
                        {experienceList.length > 1 && (
                          <button
                            type="button"
                            className="rb-remove-btn"
                            onClick={() => removeListItem(setExperienceList, idx, 1)}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      <div className="rb-two-inputs">
                        <div className="rb-field">
                          <label className="rb-field-label">
                            Role / Job Title <span className="rb-req-star">*</span>
                          </label>
                          <input
                            type="text"
                            className="modal-input"
                            placeholder="e.g. Sales and Marketing Intern"
                            value={exp.title}
                            onChange={(e) => updateListItem(setExperienceList, idx, 'title', e.target.value)}
                          />
                        </div>
                        <div className="rb-field">
                          <label className="rb-field-label">
                            Date Range <span className="rb-req-star">*</span>
                          </label>
                          <input
                            type="text"
                            className="modal-input"
                            placeholder="e.g. August 2024 - January 2025"
                            value={exp.date_range}
                            onChange={(e) => updateListItem(setExperienceList, idx, 'date_range', e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="rb-field">
                        <label className="rb-field-label">Company / Organization (optional)</label>
                        <input
                          type="text"
                          className="modal-input"
                          placeholder="e.g. ABC Tech Sdn Bhd"
                          value={exp.company}
                          onChange={(e) => updateListItem(setExperienceList, idx, 'company', e.target.value)}
                        />
                      </div>
                      <div className="rb-field">
                        <label className="rb-field-label">
                          Responsibilities &amp; Achievements <span className="rb-req-star">*</span>
                        </label>
                        <textarea
                          rows={3}
                          className="modal-input modal-textarea"
                          placeholder="Enter your achievements and responsibilities (one per line)..."
                          value={exp.details}
                          onChange={(e) => updateListItem(setExperienceList, idx, 'details', e.target.value)}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {/* OPTIONAL SECTIONS */}
                <div className="rb-optional-divider">
                  <button
                    type="button"
                    className="rb-optional-toggle"
                    onClick={() => setShowOptional((prev) => !prev)}
                  >
                    <div>
                      <strong>Optional Sections</strong>
                      <span>Involvement, Past Projects, Awards &amp; Certificates, Skills, References</span>
                    </div>
                    <span className="rb-toggle-pill">{showOptional ? 'Hide ▲' : 'Add Optional ▼'}</span>
                  </button>
                </div>

                {showOptional && (
                  <div className="rb-optional-body">
                    {/* LinkedIn & Skills */}
                    <div className="rb-form-section">
                      <div className="rb-sec-heading">
                        <h3>LinkedIn &amp; Skills</h3>
                        <span className="rb-opt-pill">Optional</span>
                      </div>
                      <div className="rb-field">
                        <label className="rb-field-label">LinkedIn / Portfolio Link</label>
                        <input
                          type="text"
                          className="modal-input"
                          placeholder="e.g. www.linkedin.com/in/iman-mikhail"
                          value={linkedin}
                          onChange={(e) => setLinkedin(e.target.value)}
                        />
                      </div>
                      <div className="rb-two-inputs">
                        <div className="rb-field">
                          <label className="rb-field-label">Hard Skills (comma or line separated)</label>
                          <textarea
                            rows={2}
                            className="modal-input modal-textarea"
                            placeholder="Web Development, Python, SQL, UI Design"
                            value={hardSkills}
                            onChange={(e) => setHardSkills(e.target.value)}
                          />
                        </div>
                        <div className="rb-field">
                          <label className="rb-field-label">Soft Skills (comma or line separated)</label>
                          <textarea
                            rows={2}
                            className="modal-input modal-textarea"
                            placeholder="Leadership & Mentoring, Critical Thinking, Negotiation"
                            value={softSkills}
                            onChange={(e) => setSoftSkills(e.target.value)}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Leadership & Involvement */}
                    <div className="rb-form-section">
                      <div className="rb-sec-heading">
                        <h3>Leadership &amp; Involvement</h3>
                        <div className="rb-sec-actions">
                          <span className="rb-opt-pill">Optional</span>
                          <button
                            type="button"
                            className="rb-add-btn"
                            onClick={() => setInvolvementList((prev) => [...prev, EMPTY_INVOLVEMENT()])}
                          >
                            + Add Involvement
                          </button>
                        </div>
                      </div>
                      {involvementList.map((inv, idx) => (
                        <div key={idx} className="rb-repeat-card">
                          <div className="rb-repeat-head">
                            <span>Involvement #{idx + 1}</span>
                            <button
                              type="button"
                              className="rb-remove-btn"
                              onClick={() => removeListItem(setInvolvementList, idx, 0)}
                            >
                              Remove
                            </button>
                          </div>
                          <div className="rb-two-inputs">
                            <div className="rb-field">
                              <label className="rb-field-label">Club / Committee / Role</label>
                              <input
                                type="text"
                                className="modal-input"
                                placeholder="e.g. Member of Student Parliament (DPM)"
                                value={inv.title}
                                onChange={(e) => updateListItem(setInvolvementList, idx, 'title', e.target.value)}
                              />
                            </div>
                            <div className="rb-field">
                              <label className="rb-field-label">Date Range (optional)</label>
                              <input
                                type="text"
                                className="modal-input"
                                placeholder="e.g. 2024 - 2025"
                                value={inv.date_range}
                                onChange={(e) => updateListItem(setInvolvementList, idx, 'date_range', e.target.value)}
                              />
                            </div>
                          </div>
                          <div className="rb-field">
                            <label className="rb-field-label">Details (one per line)</label>
                            <textarea
                              rows={2}
                              className="modal-input modal-textarea"
                              placeholder="Describe your contribution or activity..."
                              value={inv.details}
                              onChange={(e) => updateListItem(setInvolvementList, idx, 'details', e.target.value)}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Past Projects */}
                    <div className="rb-form-section">
                      <div className="rb-sec-heading">
                        <h3>Past / Technical Projects</h3>
                        <div className="rb-sec-actions">
                          <span className="rb-opt-pill">Optional</span>
                          <button
                            type="button"
                            className="rb-add-btn"
                            onClick={() => setProjectList((prev) => [...prev, EMPTY_PROJECT()])}
                          >
                            + Add Project
                          </button>
                        </div>
                      </div>
                      {projectList.map((pr, idx) => (
                        <div key={idx} className="rb-repeat-card">
                          <div className="rb-repeat-head">
                            <span>Project #{idx + 1}</span>
                            <button
                              type="button"
                              className="rb-remove-btn"
                              onClick={() => removeListItem(setProjectList, idx, 0)}
                            >
                              Remove
                            </button>
                          </div>
                          <div className="rb-field">
                            <label className="rb-field-label">Project Title / Role</label>
                            <input
                              type="text"
                              className="modal-input"
                              placeholder="e.g. Bachelor Degree Final Project"
                              value={pr.title}
                              onChange={(e) => updateListItem(setProjectList, idx, 'title', e.target.value)}
                            />
                          </div>
                          <div className="rb-field">
                            <label className="rb-field-label">Project Description (one per line)</label>
                            <textarea
                              rows={2}
                              className="modal-input modal-textarea"
                              placeholder="Developed an application using..."
                              value={pr.details}
                              onChange={(e) => updateListItem(setProjectList, idx, 'details', e.target.value)}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Awards, Certificates & Languages */}
                    <div className="rb-form-section">
                      <div className="rb-sec-heading">
                        <h3>Awards, Certificates &amp; Languages</h3>
                        <span className="rb-opt-pill">Optional</span>
                      </div>
                      <div className="rb-field">
                        <label className="rb-field-label">Certificates / Certifications (comma separated)</label>
                        <input
                          type="text"
                          className="modal-input"
                          placeholder="e.g. Microsoft AI Certified, SAS Viya Certificate"
                          value={certifications}
                          onChange={(e) => setCertifications(e.target.value)}
                        />
                      </div>
                      <div className="rb-two-inputs">
                        <div className="rb-field">
                          <label className="rb-field-label">Awards (comma separated)</label>
                          <input
                            type="text"
                            className="modal-input"
                            placeholder="e.g. First Class Diploma Graduate Award"
                            value={awards}
                            onChange={(e) => setAwards(e.target.value)}
                          />
                        </div>
                        <div className="rb-field">
                          <label className="rb-field-label">Languages (comma separated)</label>
                          <input
                            type="text"
                            className="modal-input"
                            placeholder="e.g. English, Malay"
                            value={languages}
                            onChange={(e) => setLanguages(e.target.value)}
                          />
                        </div>
                      </div>
                    </div>

                    {/* References */}
                    <div className="rb-form-section">
                      <div className="rb-sec-heading">
                        <h3>References</h3>
                        <div className="rb-sec-actions">
                          <span className="rb-opt-pill">Optional</span>
                          <button
                            type="button"
                            className="rb-add-btn"
                            onClick={() => setReferenceList((prev) => [...prev, EMPTY_REFERENCE()])}
                          >
                            + Add Reference
                          </button>
                        </div>
                      </div>
                      {referenceList.map((rf, idx) => (
                        <div key={idx} className="rb-repeat-card">
                          <div className="rb-repeat-head">
                            <span>Reference #{idx + 1}</span>
                            <button
                              type="button"
                              className="rb-remove-btn"
                              onClick={() => removeListItem(setReferenceList, idx, 0)}
                            >
                              Remove
                            </button>
                          </div>
                          <div className="rb-two-inputs">
                            <div className="rb-field">
                              <label className="rb-field-label">Reference Name</label>
                              <input
                                type="text"
                                className="modal-input"
                                placeholder="e.g. Puan Hannani Binti Aman"
                                value={rf.name}
                                onChange={(e) => updateListItem(setReferenceList, idx, 'name', e.target.value)}
                              />
                            </div>
                            <div className="rb-field">
                              <label className="rb-field-label">Title / Relationship</label>
                              <input
                                type="text"
                                className="modal-input"
                                placeholder="e.g. University Advisor"
                                value={rf.role}
                                onChange={(e) => updateListItem(setReferenceList, idx, 'role', e.target.value)}
                              />
                            </div>
                          </div>
                          <div className="rb-two-inputs">
                            <div className="rb-field">
                              <label className="rb-field-label">Email</label>
                              <input
                                type="email"
                                className="modal-input"
                                placeholder="e.g. hanani@uthm.edu.my"
                                value={rf.email}
                                onChange={(e) => updateListItem(setReferenceList, idx, 'email', e.target.value)}
                              />
                            </div>
                            <div className="rb-field">
                              <label className="rb-field-label">Contact Number</label>
                              <input
                                type="text"
                                className="modal-input"
                                placeholder="e.g. 07-950 8925"
                                value={rf.phone}
                                onChange={(e) => updateListItem(setReferenceList, idx, 'phone', e.target.value)}
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Footer Validation Status + Generate Resume Button */}
              <div className="rb-modal-footer">
                {formError && <div className="error-banner" style={{ marginBottom: '0.75rem' }}>{formError}</div>}

                <div className={`rb-validation-bar ${isFormValid ? 'is-ready' : 'is-missing'}`}>
                  {isFormValid ? (
                    <span>✓ All essential information filled — ready to generate your resume.</span>
                  ) : (
                    <span>
                      Missing compulsory fields: <strong>{missingRequired.join(', ')}</strong>
                    </span>
                  )}
                </div>

                <button
                  type="submit"
                  className="btn-analyze rb-generate-btn"
                  disabled={!isFormValid || isGenerating}
                >
                  {isGenerating ? 'GENERATING RESUME...' : 'GENERATE RESUME'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
