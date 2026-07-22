import {
    createUserWithEmailAndPassword,
    onAuthStateChanged,
    signInWithEmailAndPassword,
    signOut,
    updateProfile
} from "https://www.gstatic.com/firebasejs/12.15.0/firebase-auth.js";
import {
    addDoc,
    collection,
    deleteDoc,
    doc,
    getDoc,
    getDocs,
    query,
    setDoc,
    updateDoc,
    where
} from "https://www.gstatic.com/firebasejs/12.15.0/firebase-firestore.js";
import {
    getDownloadURL,
    ref,
    uploadBytes
} from "https://www.gstatic.com/firebasejs/12.15.0/firebase-storage.js";
import { auth, db, secondaryAuth, storage } from "./firebase-init.js";

const page = document.body.dataset.page || "home";

const THEME_STORAGE_KEY = "bhf_theme";
const CONTENT_STORE_KEY = "bhf_admin_content";
const CERT_TEMPLATE_STORE_KEY = "bhf_certificate_template";
const ENROLLMENT_STORE_KEY = "bhf_user_enrollments";
const COURSE_ACCESS_STORE_KEY = "bhf_course_access_payments";
const PROFILE_PHOTO_STORE_KEY = "bhf_profile_photo";
const USER_CONTACT_STORE_KEY = "bhf_user_contact";
const ADMIN_EMAIL = "admin@bhf.com";
const GEMINI_IMAGE_API_KEY = "AQ.Ab8RN6IqpPu0LEGIJR9Vz0UtlGDwkAgX2xYGMwrseVni1U32Gw";
const GEMINI_IMAGE_MODEL = "gemini-flash-2.5";
// WARNING: Embedding an API key in client-side code is not secure for production.
// For a real deployment, proxy Gemini image calls through a server-side endpoint
// and do not publish the secret in browser JavaScript.
const LAST_USER_SNAPSHOT_KEY = "bhf_last_user_snapshot";

const getLastUserSnapshot = () => {
  try {
    const raw = localStorage.getItem(LAST_USER_SNAPSHOT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const getStoredTheme = () => {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) || "";
  } catch {
    return "";
  }
};

const saveStoredTheme = (theme) => {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage failures.
  }
};

const getPreferredTheme = () => {
  if (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
};

const applyTheme = (theme) => {
  const resolvedTheme = theme === "dark" ? "dark" : "light";
  document.body.dataset.theme = resolvedTheme;
  document.documentElement.setAttribute("data-theme", resolvedTheme);
  const toggle = document.getElementById("bhf-theme-toggle");
  if (toggle) {
    toggle.setAttribute("aria-pressed", resolvedTheme === "dark" ? "true" : "false");
    toggle.textContent = resolvedTheme === "dark" ? "☀️ Light mode" : "🌙 Dark mode";
    toggle.title = resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  }
};

const toggleTheme = () => {
  const currentTheme = document.body.dataset.theme === "dark" ? "dark" : "light";
  const nextTheme = currentTheme === "dark" ? "light" : "dark";
  applyTheme(nextTheme);
  saveStoredTheme(nextTheme);
};

const initThemeToggle = () => {
  let toggle = document.getElementById("bhf-theme-toggle");
  // If the toggle doesn't exist yet (on non-admin pages), create it
  if (!toggle) {
    toggle = document.createElement("button");
    toggle.id = "bhf-theme-toggle";
    toggle.type = "button";
    toggle.className = "theme-toggle";
    toggle.setAttribute("aria-label", "Toggle dark mode");
    document.body.appendChild(toggle);
  }

  const storedTheme = getStoredTheme();
  applyTheme(storedTheme || getPreferredTheme());
  toggle.removeEventListener("click", toggleTheme);
  toggle.addEventListener("click", toggleTheme);
};

const saveLastUserSnapshot = (user) => {
  try {
    if (!user) {
      localStorage.removeItem(LAST_USER_SNAPSHOT_KEY);
      return;
    }
    const { uid, email, name, role, photoURL } = user;
    localStorage.setItem(LAST_USER_SNAPSHOT_KEY, JSON.stringify({ uid, email, name, role, photoURL }));
  } catch {
    // Ignore storage issues; this cache is a UX nicety, not critical state.
  }
};

const getUserContact = (uid) => {
  if (!uid) return "";
  try {
    return localStorage.getItem(`${USER_CONTACT_STORE_KEY}_${uid}`) || "";
  } catch {
    return "";
  }
};

const saveUserContact = (uid, contact) => {
  if (!uid || typeof contact !== "string") return;
  try {
    localStorage.setItem(`${USER_CONTACT_STORE_KEY}_${uid}`, contact.trim());
  } catch {
    // ignore storage errors
  }
};

initThemeToggle();

const defaultCertificateTemplate = {
  title: "Certificate",
  subtitle: "◆ of Completion ◆",
  note: "This certifies that",
  programLabel: "Program Completed",
  programMeta: "Online Certification Program",
  signatory: "Baguio Home for the Faithful"
};

const getStoredProfilePhoto = (uid) => {
  if (!uid) return null;
  try {
    return localStorage.getItem(`${PROFILE_PHOTO_STORE_KEY}_${uid}`) || null;
  } catch {
    return null;
  }
};

const saveStoredProfilePhoto = (uid, photoUrl) => {
  if (!uid || !photoUrl) return;
  try {
    localStorage.setItem(`${PROFILE_PHOTO_STORE_KEY}_${uid}`, photoUrl);
  } catch {
    // Ignore storage issues so the UI can still function.
  }
};

const getCertificateTemplate = () => {
  const stored = localStorage.getItem(CERT_TEMPLATE_STORE_KEY);
  try {
    return stored ? { ...defaultCertificateTemplate, ...JSON.parse(stored) } : { ...defaultCertificateTemplate };
  } catch {
    return { ...defaultCertificateTemplate };
  }
};

const saveCertificateTemplate = (template) => {
  localStorage.setItem(CERT_TEMPLATE_STORE_KEY, JSON.stringify({ ...defaultCertificateTemplate, ...template }));
};

const resetCertificateTemplate = () => {
  localStorage.removeItem(CERT_TEMPLATE_STORE_KEY);
};

const applyCertificateTemplate = () => {
  const template = getCertificateTemplate();
  const setText = (selector, text) => {
    const element = document.querySelector(selector);
    if (element) element.textContent = text;
  };
  setText('.certificate-main-title', template.title);
  setText('.certificate-subtitle', template.subtitle);
  setText('.certificate-note', template.note);
  setText('.certificate-program-label', template.programLabel);
  setText('.certificate-program-meta', template.programMeta);
  setText('.certificate-signatory', template.signatory);
};

/* =============================================
   Instructor accounts (Firestore-backed "instructors" collection).
   Admins create instructor accounts from the Admin panel. An instructor's
   Firestore doc id is their Firebase Auth uid, so role lookup on login is a
   simple doc read. Instructors can create/manage their own courses, exams,
   and modules but do not get full admin access.
============================================= */
const INSTRUCTOR_COLLECTION = "instructors";
let instructorsCache = [];

const loadInstructorsCache = async () => {
  try {
    const snapshot = await getDocs(collection(db, INSTRUCTOR_COLLECTION));
    instructorsCache = snapshot.docs.map((docSnap) => ({ uid: docSnap.id, ...docSnap.data() }));
  } catch (error) {
    console.error("Failed to load instructors from Firestore", error);
    instructorsCache = [];
  }
  return instructorsCache;
};

const getInstructors = () => instructorsCache;

const getInstructorProfile = async (uid) => {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, INSTRUCTOR_COLLECTION, uid));
    return snap.exists() ? { uid: snap.id, ...snap.data() } : null;
  } catch (error) {
    console.error("Failed to load instructor profile", error);
    return null;
  }
};

// Creates a Firebase Auth account for a new instructor AND a matching
// Firestore profile doc. Runs the account creation against a secondary
// Firebase App instance so the currently signed-in admin stays logged in.
const createInstructorAccount = async ({ name, email, password }) => {
  const trimmedName = (name || "").trim();
  const normalizedEmail = (email || "").trim().toLowerCase();
  if (!trimmedName || !normalizedEmail || !password) {
    throw new Error("Name, email, and password are required.");
  }
  if (normalizedEmail === ADMIN_EMAIL) {
    throw new Error("This email is reserved for admin access.");
  }
  if (password.length < 6) {
    throw new Error("Password must be at least 6 characters long.");
  }

  const credential = await createUserWithEmailAndPassword(secondaryAuth, normalizedEmail, password);
  try {
    await updateProfile(credential.user, { displayName: trimmedName });
    await setDoc(doc(db, INSTRUCTOR_COLLECTION, credential.user.uid), {
      name: trimmedName,
      email: normalizedEmail,
      createdAt: new Date().toISOString(),
      createdBy: currentUser?.uid || null,
      active: true
    });
  } finally {
    // Always sign the secondary session back out, regardless of outcome, so
    // it never lingers as an authenticated session in this browser tab.
    await signOut(secondaryAuth).catch(() => {});
  }
  await loadInstructorsCache();
  return credential.user.uid;
};

// Revokes portal access by removing the Firestore profile doc. The
// Firebase Auth account itself is left intact (client SDKs cannot delete
// other users' auth accounts), but without a Firestore doc the person will
// no longer resolve to the "instructor" role on login.
const removeInstructorAccount = async (uid) => {
  await deleteDoc(doc(db, INSTRUCTOR_COLLECTION, uid));
  await loadInstructorsCache();
};


let currentUser = null; // { uid, email, name, role }
let resolveAuthReady;
const authReadyPromise = new Promise((resolve) => {
  resolveAuthReady = resolve;
});

// Every account (student, instructor, or admin) gets a lightweight profile
// doc in the "users" collection on login. This is what the admin dashboard
// counts for "Total Users" — it can't be derived from Firebase Auth alone
// because listing Auth users requires a backend Admin SDK, and it can't be
// derived from "enrollments" alone because plenty of accounts sign up
// without ever enrolling in a course. Using { merge: true } means this also
// silently backfills a Firestore profile for accounts that were created
// before this doc existed, the next time they log in.
const syncUserProfile = async (user, role, name) => {
  if (!user?.uid) return;
  const emailKey = (user.email || "").trim().toLowerCase();
  if (!emailKey) return;
  try {
    const existing = await getDoc(doc(db, "users", emailKey));
    await setDoc(doc(db, "users", emailKey), {
      uid: user.uid,
      name: name || "",
      email: emailKey,
      role,
      createdAt: existing.exists() ? (existing.data().createdAt || new Date().toISOString()) : new Date().toISOString(),
      lastLoginAt: new Date().toISOString()
    }, { merge: true });
  } catch (error) {
    console.error("Failed to sync user profile", error);
  }
};

onAuthStateChanged(auth, async (user) => {
  if (user) {
    const email = (user.email || "").toLowerCase();
    let role = "user";
    let instructorProfile = null;
    if (email === ADMIN_EMAIL) {
      role = "admin";
    } else {
      instructorProfile = await getInstructorProfile(user.uid);
      if (instructorProfile && instructorProfile.active !== false) {
        role = "instructor";
      }
    }
    const displayName = user.displayName || instructorProfile?.name || (email === ADMIN_EMAIL ? "Admin" : email.split("@")[0]);
    currentUser = {
      uid: user.uid,
      email: user.email,
      name: displayName,
      role,
      photoURL: user.photoURL || getStoredProfilePhoto(user.uid) || null
    };
    // Fire-and-forget: don't block login/render on this write.
    syncUserProfile(user, role, displayName);
  } else {
    currentUser = null;
  }
  // Keep the optimistic-render cache in sync with the real, confirmed auth
  // state so the next page navigation can render instantly and correctly.
  saveLastUserSnapshot(currentUser);
  resolveAuthReady();
  updateHeaderAuthLink();
});

/* =============================================
   Firestore-backed course catalog (replaces old
   localStorage "bhf_course_catalog")
============================================= */
let coursesCache = [];
let resolveCoursesReady;
const coursesReadyPromise = new Promise((resolve) => {
  resolveCoursesReady = resolve;
});

const loadCoursesCache = async () => {
  try {
    const snapshot = await getDocs(collection(db, "courses"));
    coursesCache = snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
  } catch (error) {
    console.error("Failed to load courses from Firestore", error);
    coursesCache = [];
  } finally {
    resolveCoursesReady();
  }
};

/* =============================================
   Program categories stored in Firestore so admins
   can manage them from the Admin panel.
============================================= */
let categoriesCache = [];

const loadCategoriesCache = async () => {
  try {
    const snapshot = await getDocs(collection(db, "categories"));
    categoriesCache = snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
  } catch (error) {
    console.error("Failed to load categories from Firestore", error);
    categoriesCache = [];
  }
};

// Categories hidden site-wide regardless of what's saved in Firestore.
// (Add more lowercase names here if other categories need to be hidden.)
const HIDDEN_CATEGORY_NAMES = new Set(["engineering", "architect", "fasdfsadf", "custom programs", "hey"]);

const getSavedCategories = () =>
  categoriesCache.filter((c) => !HIDDEN_CATEGORY_NAMES.has((c.name || "").trim().toLowerCase()));

const normalizeCategoryName = (name) => (name || "").trim().toLowerCase();

const addSavedCategory = async (name) => {
  const normalized = normalizeCategoryName(name);
  if (!normalized) throw new Error("Invalid category name");
  const existing = categoriesCache.find((c) => normalizeCategoryName(c.name) === normalized);
  if (existing) return existing;
  await addDoc(collection(db, "categories"), { name: name.trim() });
  await loadCategoriesCache();
  return categoriesCache.find((c) => normalizeCategoryName(c.name) === normalized);
};

const removeSavedCategory = async (name) => {
  const normalized = normalizeCategoryName(name);
  const existing = categoriesCache.find((c) => normalizeCategoryName(c.name) === normalized);
  if (existing) {
    await deleteDoc(doc(db, "categories", existing.id));
    await loadCategoriesCache();
  }
  return categoriesCache;
};

/* =============================================
   Server-backed content overrides so admin edits persist
   across devices and visitors.
============================================= */
let overridesCache = {};

const loadOverridesCache = async () => {
  try {
    const snapshot = await getDocs(collection(db, "overrides"));
    const map = {};
    snapshot.docs.forEach((docSnap) => {
      const data = docSnap.data();
      const pageKey = data.page || "home";
      map[pageKey] = map[pageKey] || {};
      map[pageKey][data.selector] = { type: data.type, value: data.value, id: docSnap.id };
    });
    overridesCache = map;
  } catch (error) {
    console.error("Failed to load overrides from Firestore", error);
    overridesCache = {};
  }
};

const saveRemoteOverride = async (pageKey, selector, entry) => {
  try {
    const q = query(collection(db, "overrides"), where("page", "==", pageKey), where("selector", "==", selector));
    const snapshot = await getDocs(q);
    if (!snapshot.empty) {
      await updateDoc(doc(db, "overrides", snapshot.docs[0].id), { page: pageKey, selector, ...entry });
    } else {
      await addDoc(collection(db, "overrides"), { page: pageKey, selector, ...entry });
    }
    await loadOverridesCache();
  } catch (err) {
    console.error("Failed to save override to Firestore", err);
    throw err;
  }
};

const removeRemoteOverride = async (pageKey, selector) => {
  try {
    const q = query(collection(db, "overrides"), where("page", "==", pageKey), where("selector", "==", selector));
    const snapshot = await getDocs(q);
    if (!snapshot.empty) {
      await deleteDoc(doc(db, "overrides", snapshot.docs[0].id));
      await loadOverridesCache();
    }
  } catch (err) {
    console.error("Failed to remove override from Firestore", err);
    throw err;
  }
};

const normalizeCourseTitle = (title) => {
  return (title || "").trim().toLowerCase();
};

// Synchronous read from the in-memory cache that loadCoursesCache() fills
// from Firestore on startup. Kept synchronous so all the existing render
// functions below don't need to change.
// Courses hidden site-wide regardless of what's saved in Firestore.
// (Add more lowercase titles here if other courses need to be hidden.)
const HIDDEN_COURSE_TITLES = new Set(["engineer foundations (free)"]);

const getSavedCourses = () =>
  coursesCache.filter((c) => !HIDDEN_COURSE_TITLES.has((c.title || "").trim().toLowerCase()));

const findSavedCourse = (title) => {
  const normalized = normalizeCourseTitle(title);
  return coursesCache.find((course) => normalizeCourseTitle(course.title) === normalized) || null;
};

const updateSavedCourse = async (title, updates) => {
  const normalized = normalizeCourseTitle(title);
  const existing = coursesCache.find((item) => normalizeCourseTitle(item.title) === normalized);
  if (!existing) return null;
  await updateDoc(doc(db, "courses", existing.id), updates);
  // Automatically save the new category if it's being updated
  if (updates.category) {
    try {
      await addSavedCategory(updates.category);
    } catch (err) {
      console.warn('Failed to save course category:', err);
    }
  }
  await loadCoursesCache();
  return findSavedCourse(title);
};

const removeSavedCourse = async (title) => {
  const normalized = normalizeCourseTitle(title);
  const existing = coursesCache.find((item) => normalizeCourseTitle(item.title) === normalized);
  if (existing) {
    await deleteDoc(doc(db, "courses", existing.id));
    await loadCoursesCache();
  }
  return coursesCache;
};

const addSavedCourse = async (course) => {
  const normalized = normalizeCourseTitle(course.title);
  const existing = coursesCache.find((item) => normalizeCourseTitle(item.title) === normalized);
  if (existing) {
    await updateDoc(doc(db, "courses", existing.id), course);
  } else {
    await addDoc(collection(db, "courses"), course);
  }
  // Automatically save the course category if it doesn't exist
  if (course.category) {
    try {
      await addSavedCategory(course.category);
    } catch (err) {
      console.warn('Failed to save course category:', err);
    }
  }
  await loadCoursesCache();
  return course;
};

const getCourseCatalog = () => {
  const saved = getSavedCourses();
  const savedMap = saved.reduce((map, course) => {
    map[normalizeCourseTitle(course.title)] = course;
    return map;
  }, {});

  const base = typeof BHF_COURSES !== "undefined"
    ? BHF_COURSES.map((course) => savedMap[normalizeCourseTitle(course.title)] || course)
    : [];

  const extra = saved.filter(
    (course) => !base.some((baseCourse) => normalizeCourseTitle(baseCourse.title) === normalizeCourseTitle(course.title))
  );

  return [...base, ...extra];
};

const ensurePdfWorker = () => {
  if (window.pdfjsLib && pdfjsLib.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
  }
};

const extractTextFromPdfBytes = async (bytes) => {
  if (!window.pdfjsLib || !pdfjsLib.getDocument) {
    throw new Error('PDF.js library is not loaded.');
  }
  ensurePdfWorker();
  const loadingTask = pdfjsLib.getDocument({ data: bytes });
  const pdf = await loadingTask.promise;
  const pageTexts = [];
  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    // pdf.js gives us each text fragment with its own position on the page
    // (item.transform[5] is the fragment's Y coordinate). The old code just
    // joined every fragment on a page with a single space, which collapsed
    // an entire page — headings, paragraphs, quiz options, everything —
    // into one unbroken line. That made line-anchored parsing (module
    // headings, "Q:" questions, "A)" options, "Answer:" lines) impossible
    // to detect unless each one sat on its own PDF page.
    //
    // Instead, group fragments into rows by Y position (allowing a small
    // tolerance for sub-pixel jitter within the same visual line), and join
    // rows with newlines. This reconstructs the PDF's real line breaks so
    // multi-line content (module body text, quiz Q/A/Answer blocks) on a
    // single page parses correctly.
    const items = content.items.filter((item) => item.str !== undefined);
    const rows = [];
    let currentRow = null;
    let currentY = null;
    const Y_TOLERANCE = 2.5;
    items.forEach((item) => {
      const y = item.transform ? item.transform[5] : 0;
      if (currentRow && currentY !== null && Math.abs(y - currentY) <= Y_TOLERANCE) {
        currentRow.push(item.str);
      } else {
        if (currentRow) rows.push(currentRow.join(''));
        currentRow = [item.str];
        currentY = y;
      }
    });
    if (currentRow) rows.push(currentRow.join(''));
    pageTexts.push(rows.join('\n'));
  }
  await pdf.destroy();
  return pageTexts.join('\n');
};

const parseCourseTextFromPdf = (text) => {
  const lines = text
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim().replace(/\s+/g, ' '))
    .filter(Boolean);

  const modules = [];
  const questions = [];
  let currentModule = null;
  let currentQuestion = null;
  let mode = 'module';

  const closeCurrentQuestion = () => {
    if (currentQuestion) {
      if (currentQuestion.options.length < 4) {
        while (currentQuestion.options.length < 4) {
          currentQuestion.options.push('Option placeholder');
        }
      }
      if (currentQuestion.answer == null) {
        currentQuestion.answer = 0;
      }
      if (mode === 'exam') {
        questions.push(currentQuestion);
      } else if (mode === 'module-quiz' && currentModule) {
        currentModule.quiz = currentModule.quiz || [];
        currentModule.quiz.push(currentQuestion);
      } else {
        questions.push(currentQuestion);
      }
      currentQuestion = null;
    }
  };

  const closeCurrentModule = () => {
    if (currentQuestion) closeCurrentQuestion();
    if (currentModule) {
      currentModule.content = currentModule.content.trim();
      modules.push(currentModule);
      currentModule = null;
    }
  };

  const normalizeAnswer = (raw) => {
    const normalized = raw.trim().toUpperCase();
    if (/^[A-D]$/.test(normalized)) {
      return ['A', 'B', 'C', 'D'].indexOf(normalized);
    }
    const numeric = parseInt(normalized.replace(/[^0-9]/g, ''), 10);
    return Number.isFinite(numeric) && numeric >= 1 ? Math.max(0, numeric - 1) : 0;
  };

  // Requires a colon/dash/period (with optional digits) right after the
  // keyword, e.g. "Module 1:" or "Module:" or "Lesson 2 -". This avoids
  // false-matching an ordinary sentence that happens to start with the
  // word "module" after line wrapping (e.g. "...The module also covers...").
  const moduleHeadingRegex = /^(?:Module|Lesson|Chapter)\s*(?:\d+\s*)?[:\-.]\s*(.*)$/i;
  const quizHeadingRegex = /^(?:Module\s*Quiz|Quiz|Review\s*Quiz|Practice\s*Quiz)[:]?\s*(.*)$/i;
  const examHeadingRegex = /^(?:Final\s*Exam|Certification\s*Exam|Exam|Assessment|Practice\s*Test)[:]?\s*(.*)$/i;
  const questionHeadingRegex = /^(?:Q(?:uestion)?\s*\d*[:\-.]?\s*)(.*\?)$/i;
  const numberedQuestionRegex = /^(?:\d+\.|\d+\))\s*(.*\?)$/i;
  const optionRegex = /^(?:[A-D]|\d+)\s*[\).:-]\s*(.+)$/i;
  const answerRegex = /^(?:Answer|Correct Answer|Solution|Key)[:]?\s*(.+)$/i;

  lines.forEach((line) => {
    const moduleMatch = line.match(moduleHeadingRegex);
    const quizMatch = line.match(quizHeadingRegex);
    const examMatch = line.match(examHeadingRegex);
    const questionMatch = line.match(questionHeadingRegex) || line.match(numberedQuestionRegex);
    const optionMatch = line.match(optionRegex);
    const answerMatch = line.match(answerRegex);

    if (moduleMatch && moduleMatch[1]) {
      closeCurrentModule();
      currentModule = { title: moduleMatch[1].trim() || `Module ${modules.length + 1}`, content: '', quiz: [] };
      mode = 'module';
      return;
    }

    if (quizMatch) {
      closeCurrentQuestion();
      mode = 'module-quiz';
      if (!currentModule) {
        currentModule = { title: `Module ${modules.length + 1}`, content: '', quiz: [] };
      }
      return;
    }

    if (examMatch) {
      closeCurrentQuestion();
      closeCurrentModule();
      mode = 'exam';
      return;
    }

    if (answerMatch) {
      if (currentQuestion) {
        currentQuestion.answer = normalizeAnswer(answerMatch[1]);
      }
      return;
    }

    if (questionMatch) {
      closeCurrentQuestion();
      const questionText = questionMatch[1].trim();
      currentQuestion = { q: questionText, options: [], answer: 0 };
      return;
    }

    if (optionMatch && currentQuestion) {
      currentQuestion.options.push(optionMatch[1].trim());
      return;
    }

    if (currentQuestion && line.endsWith('?') && currentQuestion.options.length === 0) {
      // Some PDFs may split question text across lines.
      currentQuestion.q = `${currentQuestion.q} ${line}`.trim();
      return;
    }

    if (currentModule && mode === 'module') {
      currentModule.content += `${line} `;
    }
  });

  closeCurrentQuestion();
  closeCurrentModule();

  if (!modules.length && text.trim()) {
    modules.push({ title: 'Module 1', content: text.trim(), quiz: [] });
  }

  return {
    modules: modules.map((module, index) => ({
      title: module.title || `Module ${index + 1}`,
      content: module.content || '',
      quiz: Array.isArray(module.quiz) ? module.quiz : []
    })),
    questions: questions.map((question) => ({
      q: question.q || 'Question',
      options: question.options.length ? question.options : ['Option 1', 'Option 2', 'Option 3', 'Option 4'],
      answer: Number.isFinite(question.answer) ? question.answer : 0
    }))
  };
};

const parseCoursePdfIntoCourseData = async ({ file, url }) => {
  const sourceBytes = file ? await file.arrayBuffer() : null;
  if (!sourceBytes && url) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error('Unable to download PDF from provided URL.');
    }
    const buffer = await response.arrayBuffer();
    return parseCourseTextFromPdf(await extractTextFromPdfBytes(buffer));
  }
  if (!sourceBytes) {
    throw new Error('No PDF source provided for parsing.');
  }
  const text = await extractTextFromPdfBytes(sourceBytes);
  return parseCourseTextFromPdf(text);
};

const getEnrollments = () => {
  const stored = localStorage.getItem(ENROLLMENT_STORE_KEY);
  try {
    return stored ? JSON.parse(stored) : {};
  } catch {
    return {};
  }
};

const saveEnrollments = (enrollments) => {
  localStorage.setItem(ENROLLMENT_STORE_KEY, JSON.stringify(enrollments));
};

const getCourseAccessPayments = (email) => {
  const normalizedEmail = (email || "").trim().toLowerCase();
  if (!normalizedEmail) return {};
  const stored = localStorage.getItem(COURSE_ACCESS_STORE_KEY);
  try {
    const data = stored ? JSON.parse(stored) : {};
    return data[normalizedEmail] || {};
  } catch {
    return {};
  }
};

const saveCourseAccessPayments = (email, payments) => {
  const normalizedEmail = (email || "").trim().toLowerCase();
  if (!normalizedEmail) return;
  const stored = localStorage.getItem(COURSE_ACCESS_STORE_KEY);
  try {
    const data = stored ? JSON.parse(stored) : {};
    data[normalizedEmail] = payments;
    localStorage.setItem(COURSE_ACCESS_STORE_KEY, JSON.stringify(data));
  } catch {
    const data = {};
    data[normalizedEmail] = payments;
    localStorage.setItem(COURSE_ACCESS_STORE_KEY, JSON.stringify(data));
  }
};

const hasPurchasedCourseAccess = (courseTitle, email) => {
  const normalizedTitle = normalizeCourseTitle(courseTitle);
  const payments = getCourseAccessPayments(email);
  return Boolean(payments[normalizedTitle]);
};

const markCourseAccessPaid = (courseTitle, email) => {
  const normalizedTitle = normalizeCourseTitle(courseTitle);
  const payments = getCourseAccessPayments(email);
  payments[normalizedTitle] = {
    paidAt: new Date().toISOString(),
    courseTitle: courseTitle?.trim() || normalizedTitle
  };
  saveCourseAccessPayments(email, payments);
  return payments[normalizedTitle];
};

const courseRequiresPayment = (course) => {
  // The instructor's explicit Free/Paid choice (accessRule) always wins.
  // Only fall back to guessing from the course level for older courses
  // that were saved before this field existed.
  if (course?.accessRule === "free" || course?.accessRule === "paid") {
    return course.accessRule === "paid";
  }
  const level = (course?.level || "Intermediate").toLowerCase();
  return level === "intermediate" || level === "advanced";
};

const canAccessCourse = (course, email) => {
  if (!courseRequiresPayment(course)) return true;
  return hasPurchasedCourseAccess(course?.title || course?.course || "", email);
};

const canAccessCertificate = (course, email) => {
  return hasPurchasedCourseAccess(course?.title || course?.course || "", email);
};

const mergeCoursesWithSaved = (defaultCourses) => {
  const savedCourses = getSavedCourses();
  const normalizedSaved = savedCourses.reduce((map, course) => {
    map[normalizeCourseTitle(course.title)] = course;
    return map;
  }, {});

  const merged = defaultCourses.map((course) => {
    const saved = normalizedSaved[normalizeCourseTitle(course.title)];
    return saved ? { ...course, ...saved } : course;
  });

  const extraSaved = savedCourses.filter(
    (course) => !merged.some((item) => normalizeCourseTitle(item.title) === normalizeCourseTitle(course.title))
  );

  // Filter out inactive courses from display (active defaults to true if not set)
  const allCourses = [...merged, ...extraSaved];
  return allCourses.filter((course) => course.active !== false);
};

/* =============================================
   BHF Course Catalog (defined early for page logic)
   Edit titles, descriptions, and images here —
   both programs.html and course-detail.html read
   from this single list.
============================================= */
const BHF_COURSES = [
  // ---------- Hospitality Management ----------
  { title: "Hospitality Management Fundamentals", category: "Hospitality Management",
    desc: "Learn the core concepts of hotel and resort operations, guest relations, and industry standards.",
    img: "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=600&q=80",
    learning: [
      "Master hospitality industry structure and key business models",
      "Understand guest journey mapping and service cycles",
      "Learn quality standards and customer satisfaction metrics",
      "Develop leadership skills for hospitality teams",
      "Understand revenue management and profitability drivers"
    ]
  },
  { title: "Hospitality Essentials (Free)", category: "Hospitality Management",
    desc: "A free beginner-friendly course covering guest service basics, front-desk expectations, and workplace professionalism in hospitality.",
    img: "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=600&q=80",
    level: "Beginner",
    duration: "2 Weeks",
    accessRule: "free",
    learning: [
      "Understand the basics of guest service and hospitality etiquette",
      "Learn how front-desk and service teams support guests",
      "Build professional communication and workplace readiness skills",
      "Explore common hospitality roles and daily operations"
    ]
  },
	  { title: "Front Office Operations", category: "Hospitality Management",
	    desc: "Master check-in/check-out procedures, reservation systems, billing, and guest service management.",
	    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRC3m27M10uOmuQWed1J1naNQjdkR8tymm--TT_y23RWg&s=10",
	    learning: [
        "Operate modern property management systems (PMS)",
        "Execute flawless check-in and check-out procedures",
        "Manage reservations, modifications, and cancellations",
        "Handle guest complaints and special requests professionally",
        "Perform accurate billing and financial reconciliation"
      ]
	  },
	  { title: "Food & Beverage Service Management", category: "Hospitality Management",
	    desc: "Understand restaurant operations, menu planning, table service, and quality control.",
	    img: "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=600&q=80",
	    learning: [
        "Plan menus and manage food costs and inventory",
        "Master table service standards and etiquette",
        "Develop wine and beverage pairing knowledge",
        "Implement food safety and hygiene protocols",
        "Manage F&B operations profitably and efficiently"
      ]
	  },
	  { title: "Housekeeping & Accommodation Management", category: "Hospitality Management",
	    desc: "Learn room maintenance, sanitation standards, linen management, and facility safety protocols.",
	    img: "https://images.unsplash.com/photo-1631049307264-da0ec9d70304?auto=format&fit=crop&w=600&q=80",
	    learning: [
        "Maintain international housekeeping standards and cleanliness",
        "Manage linen and laundry operations efficiently",
        "Implement preventive maintenance schedules",
        "Train and supervise housekeeping teams effectively",
        "Ensure guest room safety and quality assurance"
      ]
	  },
	  { title: "Tourism & Travel Services", category: "Hospitality Management",
	    desc: "Study tour planning, destination management, ticketing, and customer service in the travel industry.",
	    img: "https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=600&q=80",
	    learning: [
        "Plan and execute memorable tour itineraries",
        "Master ticketing systems and travel logistics",
        "Understand visa, documentation, and travel regulations",
        "Manage destination knowledge and local partnerships",
        "Deliver exceptional customer experiences in travel services"
      ]
	  },

  // ---------- Accounting & Finance ----------
  { title: "Basic Bookkeeping & Accounting", category: "Accounting & Finance",
    desc: "Learn double-entry bookkeeping, recording transactions, and preparing basic financial statements.",
    img: "https://images.unsplash.com/photo-1554224311-beee415c201f?auto=format&fit=crop&w=600&q=80",
    learning: [
      "Master double-entry bookkeeping principles and mechanics",
      "Classify and record various business transactions accurately",
      "Understand general ledger, journals, and trial balance",
      "Prepare basic financial statements (income statement, balance sheet)",
      "Apply fundamental accounting concepts and conventions"
    ]
  },
	  { title: "Financial Reporting & Analysis", category: "Accounting & Finance",
	    desc: "Understand how to prepare, interpret, and analyze financial reports for business decision-making.",
	    img: "https://images.unsplash.com/photo-1535604142269-dcb2c4e47854?auto=format&fit=crop&w=600&q=80",
	    learning: [
        "Prepare comprehensive financial statements (GAAP compliant)",
        "Analyze financial ratios and performance metrics",
        "Interpret cash flow statements and working capital",
        "Conduct horizontal and vertical financial analysis",
        "Use financial data to support business decision-making"
      ]
	  },
	  { title: "Taxation & Business Compliance", category: "Accounting & Finance",
	    desc: "Get familiar with local tax laws, filing requirements, payroll accounting, and government regulations.",
	    img: "https://images.unsplash.com/photo-1460925895917-adf4e565db12?auto=format&fit=crop&w=600&q=80",
	    learning: [
        "Navigate complex tax laws and filing requirements",
        "Calculate and manage payroll withholdings and compliance",
        "Understand different business entity tax implications",
        "Prepare tax returns and maintain compliance documentation",
        "Stay current with changing regulations and amendments"
      ]
	  },
	  { title: "Accounting Software Applications", category: "Accounting & Finance",
	    desc: "Hands-on training in QuickBooks, Xero, and other tools used to manage business finances.",
	    img: "https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=600&q=80",
	    learning: [
        "Operate QuickBooks and Xero with proficiency",
        "Set up chart of accounts and company files",
        "Automate invoicing, expenses, and payroll workflows",
        "Generate custom reports and financial dashboards",
        "Integrate accounting software with other business systems"
      ]
	  },
	  { title: "Cost Accounting & Budgeting", category: "Accounting & Finance",
	    desc: "Learn to calculate production costs, prepare budgets, and control expenses for profitability.",
	    img: "https://images.unsplash.com/photo-1631634542175-112a4c60e11c?auto=format&fit=crop&w=600&q=80",
	    learning: [
        "Calculate and analyze direct and indirect production costs",
        "Prepare comprehensive budgets across all departments",
        "Monitor budget variances and implement corrective actions",
        "Understand cost-benefit analysis and profitability management",
        "Use cost data for strategic pricing and product decisions"
      ]
	  },

  // ---------- Information Technology ----------
  { title: "Computer Systems Servicing", category: "Information Technology",
    desc: "Learn to assemble, install, configure, and maintain computer hardware and software systems.",
    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSkH9RNW3uxuz41bMj7bQQWymRW3ZcwQr2yevEZKCau2A&s=10",
    learning: [
      "Assemble and configure computer hardware components",
      "Install and configure operating systems and drivers",
      "Troubleshoot hardware and software problems systematically",
      "Perform maintenance and preventive care on systems",
      "Diagnose and resolve performance and connectivity issues"
    ]
  },
	  { title: "Office Productivity Applications", category: "Information Technology",
	    desc: "Master Microsoft Office and Google Workspace to improve efficiency in daily business tasks.",
	    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTh0iqJLPHlVmw-Gfwb5dA8AW9MYeN8TS1jsUim9FFRZA&s=10",
	    learning: [
        "Use Word, Excel, and PowerPoint at advanced levels",
        "Master data analysis and pivot tables in Excel",
        "Create professional presentations with animations",
        "Collaborate using Google Workspace and OneDrive",
        "Automate tasks using macros and formulas"
      ]
	  },
	  { title: "Web Design & Development", category: "Information Technology",
	    desc: "Learn HTML, CSS, and JavaScript to build functional, responsive, and user-friendly websites.",
	    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSNCQ8z0aEXoHaDzam79rccBTG_K48YjSjhofORheyeFQ&s=10",
	    learning: [
        "Build semantic and accessible HTML structures",
        "Master CSS for responsive and adaptive design",
        "Use JavaScript for interactive user experiences",
        "Optimize websites for performance and SEO",
        "Deploy and maintain websites on web servers"
      ]
	  },
	  { title: "Computer Networking & Security", category: "Information Technology",
	    desc: "Understand network setup, connectivity, basic security, and troubleshooting for small businesses.",
	    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSQBXyIcNm3_hmpkOgq4njhL5gOvr7y07zAI2mKiW_nGg&s=10",
	    learning: [
        "Design and configure local area networks (LANs)",
        "Implement network security protocols and firewalls",
        "Manage user access and authentication systems",
        "Monitor network performance and troubleshoot connectivity",
        "Establish data backup and disaster recovery plans"
      ]
	  },
	  { title: "Digital Literacy & Online Safety", category: "Information Technology",
	    desc: "Learn how to use technology safely, manage data, and protect information online.",
	    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSx94ap5PbwVfQa6ovF5k3ZiFH4b_bNe1NeLQvjqXXklQ&s=10",
	    learning: [
        "Recognize and avoid phishing scams and social engineering",
        "Manage strong passwords and digital identity",
        "Understand privacy settings and data protection laws",
        "Use secure communication and file sharing methods",
        "Stay safe on social media and when shopping online"
      ]
	  },

  // ---------- Business & Management ----------
  { title: "Business Administration", category: "Business & Management",
    desc: "Learn organizational structure, operations planning, and management principles for daily business.",
    img: "https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=600&q=80",
    learning: [
      "Understand organizational structures and departmental functions",
      "Develop operational plans and efficiency improvements",
      "Master administrative procedures and documentation",
      "Coordinate cross-functional team activities effectively",
      "Implement systems and processes for smooth operations"
    ]
  },
	  { title: "Entrepreneurship & Business Planning", category: "Business & Management",
	    desc: "Develop business ideas, write a business plan, and learn how to start and manage your own enterprise.",
	    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcS6mCnpBgGSqU-1FFq0xVUDHyBD9_Yb2Zpfin4Izfymow&s=10",
	    learning: [
        "Validate business ideas and conduct market research",
        "Write comprehensive business plans and financial projections",
        "Secure funding and manage startup capital",
        "Navigate legal and regulatory requirements for new businesses",
        "Scale operations while maintaining quality and profitability"
      ]
	  },
	  { title: "Human Resource Management", category: "Business & Management",
	    desc: "Study recruitment, employee relations, training, performance evaluation, and labor laws.",
	    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcR4T9gR26TGBtBTepL67heMdTi0JxkufbPVMBV54DoEtw&s=10",
	    learning: [
        "Recruit, screen, and hire qualified candidates effectively",
        "Develop employee training and development programs",
        "Conduct fair performance reviews and evaluations",
        "Manage compensation, benefits, and employee relations",
        "Ensure compliance with employment laws and regulations"
      ]
	  },
	  { title: "Marketing & Sales Strategy", category: "Business & Management",
	    desc: "Learn market research, branding, advertising, and techniques to attract and retain customers.",
	    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQiFNIAgSRC77glHFuqTt09e5XKb3vfpVfp08kTol1Abw&s=10",
	    learning: [
        "Conduct market research and competitive analysis",
        "Develop brand strategy and positioning",
        "Create integrated marketing campaigns across channels",
        "Master sales techniques and customer relationship management",
        "Measure marketing ROI and optimize campaigns"
      ]
	  },
	  { title: "Leadership & Workplace Supervision", category: "Business & Management",
	    desc: "Develop skills to lead teams, solve problems, and improve productivity in the workplace.",
	    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRhAeZFXJUr4kCKW4LmThjiJARlA6OaHl_thSE3TUbubw&s=10",
	    learning: [
        "Develop authentic leadership presence and credibility",
        "Motivate teams and build high-performing cultures",
        "Resolve conflicts and manage difficult conversations",
        "Delegate effectively and empower team members",
        "Drive performance improvements and accountability"
      ]
	  },

  // ---------- Professional Skills ----------
  { title: "Customer Service Excellence", category: "Professional Skills",
    desc: "Build communication and conflict resolution skills to deliver high-quality service to clients.",
    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRqFJGIIZ9FMZW2WyLQSq8fSgP7xFHnnM7dtqDZKOrH4g&s=10",
    learning: [
      "Listen actively and empathize with customer needs",
      "Resolve complaints and turn dissatisfied customers into advocates",
      "Communicate professionally and courteously in all interactions",
      "Manage difficult situations and emotional customers calmly",
      "Exceed expectations and build lasting customer relationships"
    ]
  },
	  { title: "Occupational Health & Safety", category: "Professional Skills",
	    desc: "Learn safety standards, risk management, and emergency procedures to maintain a safe workplace.",
	    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRdy-N0ttsKw24w3je0B-E4u0Qhw9geQEbM9jv1_qWa-g&s=10",
	    learning: [
        "Identify workplace hazards and assess risk levels",
        "Implement safety protocols and emergency procedures",
        "Investigate incidents and prevent recurrence",
        "Train employees on safety practices and protocols",
        "Maintain compliance with OSHA and regulatory standards"
      ]
	  },
	  { title: "Business Communication & Etiquette", category: "Professional Skills",
	    desc: "Improve written and verbal communication, professional correspondence, and workplace manners.",
	    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTYqZhThyo_G8Eb1bxNq2AkRgO6BFCoSVho-XBrXboROg&s=10",
	    learning: [
        "Write clear and professional emails and reports",
        "Deliver engaging presentations and public speaking",
        "Practice proper business etiquette and cultural sensitivity",
        "Navigate difficult conversations diplomatically",
        "Build professional credibility through communication excellence"
      ]
	  },
	  { title: "Time & Task Management", category: "Professional Skills",
	    desc: "Learn how to organize work, set priorities, and improve personal and team productivity.",
	    img: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcR9R5SjtfCD2FooHtOLnFy-ugsFy933urncXu5tMw2mMA&s=10",
	    learning: [
        "Use proven time management systems and tools",
        "Prioritize tasks and manage competing demands",
        "Reduce procrastination and increase productivity",
        "Organize workflows and eliminate time wasters",
        "Balance work and personal life effectively"
      ]
	  }
];

/* =============================================
   Generic placeholder lesson modules per course.
   Each module now includes detailed content and
   5 quiz questions at the end with a check answers feature.
============================================= */
function getModulesFor(courseTitle) {
  return [
    {
      title: "Module 1: Introduction & Overview",
      content: `<h3>Welcome to ${courseTitle}</h3>
      <p>This foundational module introduces the key concepts, terminology, and real-world context essential to understanding ${courseTitle}. You will explore the fundamental principles, industry standards, and best practices that form the backbone of this discipline.</p>
      
      <h4>Key Learning Objectives:</h4>
      <ul>
        <li>Understand the core definitions and terminology used in ${courseTitle}</li>
        <li>Learn the historical context and evolution of this field</li>
        <li>Identify key industry standards and regulatory requirements</li>
        <li>Explore career opportunities and professional pathways</li>
        <li>Establish a foundation for advanced learning in subsequent modules</li>
      </ul>
      
      <h4>What You'll Learn:</h4>
      <p>In this module, we will cover the essential background knowledge you need. You'll discover why this subject matters in today's professional landscape, how it integrates with other business functions, and what role you'll play in your organization. Real-world examples and case studies will illustrate how these concepts apply in practice.</p>
      
      <h4>Specific Skills & Knowledge You'll Gain:</h4>
      <ul>
        <li>Master essential terminology and industry-specific vocabulary used by professionals</li>
        <li>Understand the historical development and evolution of the field</li>
        <li>Recognize key stakeholders and their roles in the industry</li>
        <li>Identify major trends and opportunities in the market</li>
        <li>Comprehend basic processes and workflows in this domain</li>
        <li>Discover educational paths and career progression opportunities</li>
        <li>Learn fundamental business drivers and success metrics</li>
        <li>Understand the value proposition and impact on organizations</li>
      </ul>
      
      <p>This module sets the stage for deeper exploration. By the end, you should be able to articulate the core principles, understand key terminology, and see how everything connects to create a cohesive framework for success.</p>`,
      quiz: [
        { q: "What is the primary purpose of studying ${courseTitle}?", options: ["A) To pass time", "B) To develop professional competency and excel in your role", "C) To memorize facts", "D) None of the above"], answer: 1 },
        { q: "Which of the following is a key industry standard mentioned in this module?", options: ["A) Personal preferences only", "B) Established regulatory requirements and best practices", "C) Random guidelines", "D) Optional recommendations"], answer: 1 },
        { q: "What does terminology refer to in the context of this course?", options: ["A) Random words", "B) The specialized language and key terms used in this field", "C) Only technical jargon", "D) Words to ignore"], answer: 1 },
        { q: "How does this module prepare you for advanced learning?", options: ["A) It doesn't", "B) By establishing foundational knowledge and key concepts", "C) By testing your memory", "D) By providing all answers"], answer: 1 },
        { q: "What real-world application will this knowledge have in your career?", options: ["A) Limited use", "B) Direct application in professional roles and decision-making", "C) Theoretical only", "D) No practical use"], answer: 1 }
      ]
    },
    {
      title: "Module 2: Core Principles & Best Practices",
      content: `<h3>Core Principles of ${courseTitle}</h3>
      <p>This module dives deep into the fundamental principles and best practices that guide ${courseTitle}. Understanding these principles is crucial for making sound decisions and achieving professional excellence in your role.</p>
      
      <h4>Fundamental Principles:</h4>
      <ul>
        <li><strong>Principle 1: Quality & Excellence</strong> - Maintaining high standards in all activities and deliverables</li>
        <li><strong>Principle 2: Integrity & Ethics</strong> - Acting with honesty, transparency, and moral responsibility</li>
        <li><strong>Principle 3: Customer-Centricity</strong> - Prioritizing customer/stakeholder needs and satisfaction</li>
        <li><strong>Principle 4: Continuous Improvement</strong> - Regularly evaluating and enhancing processes and outcomes</li>
        <li><strong>Principle 5: Collaboration & Communication</strong> - Working effectively with others through clear communication</li>
      </ul>
      
      <h4>Best Practices Framework:</h4>
      <p>Professional best practices emerge from decades of industry experience. They represent proven methods that consistently deliver superior results. In ${courseTitle}, these practices are organized around key operational areas: planning, execution, monitoring, and optimization.</p>
      
      <h4>What You'll Learn:</h4>
      <ul>
        <li>Apply the five core principles to daily professional activities and decision-making</li>
        <li>Distinguish between effective and ineffective approaches in common scenarios</li>
        <li>Develop a personal code of professional conduct based on industry ethics</li>
        <li>Implement quality assurance methods and performance standards</li>
        <li>Create systems for continuous feedback and ongoing improvement</li>
        <li>Strengthen interpersonal and communication skills for better collaboration</li>
        <li>Build customer-focused mindsets and practices in your work</li>
        <li>Evaluate and adopt best practices relevant to your role and organization</li>
        <li>Recognize when principles are being compromised and take corrective action</li>
        <li>Mentor others on best practices and professional standards</li>
      </ul>
      
      <p>By adhering to these principles and practices, professionals can minimize risks, maximize efficiency, and build strong relationships with colleagues and stakeholders. Success in your field depends on internalizing these values and applying them consistently in your daily work.</p>`,
      quiz: [
        { q: "Which principle emphasizes meeting stakeholder requirements?", options: ["A) Integrity & Ethics", "B) Customer-Centricity", "C) Quality & Excellence", "D) Collaboration"], answer: 1 },
        { q: "What is the purpose of following best practices in ${courseTitle}?", options: ["A) To follow rules blindly", "B) To deliver consistent, superior results and minimize risks", "C) To complicate work", "D) To save time only"], answer: 1 },
        { q: "How do best practices typically develop?", options: ["A) Randomly", "B) From decades of industry experience and proven methods", "C) From individual preferences", "D) From theoretical models only"], answer: 1 },
        { q: "Why is continuous improvement important in this field?", options: ["A) It's not important", "B) To keep up with industry evolution and enhance effectiveness", "C) To confuse competitors", "D) To reduce accountability"], answer: 1 },
        { q: "What role does communication play in professional success?", options: ["A) No role", "B) Limited role", "C) Essential for effective collaboration and achieving goals", "D) Only for management"], answer: 2 }
      ]
    },
    {
      title: "Module 3: Practical Application & Case Studies",
      content: `<h3>Applying ${courseTitle} in Real-World Scenarios</h3>
      <p>Theory becomes valuable only when applied effectively. This module transitions from concepts to practice, showing you how to implement ${courseTitle} principles in actual work situations.</p>
      
      <h4>Practical Applications:</h4>
      <ul>
        <li>Scenario 1: Managing typical workplace situations using core principles</li>
        <li>Scenario 2: Solving problems with proven methodologies</li>
        <li>Scenario 3: Adapting practices to unique organizational contexts</li>
        <li>Scenario 4: Handling challenges and obstacles effectively</li>
        <li>Scenario 5: Measuring success and demonstrating value</li>
      </ul>
      
      <h4>Case Study Analysis:</h4>
      <p>Real organizations have successfully implemented ${courseTitle} practices to achieve remarkable results. By studying these case studies, you'll see:</p>
      <ul>
        <li>How companies identified problems or opportunities</li>
        <li>Which strategies and tactics they employed</li>
        <li>What results and outcomes they achieved</li>
        <li>What lessons can be applied to your own work</li>
      </ul>
      
      <h4>What You'll Learn:</h4>
      <ul>
        <li>Translate theoretical concepts into practical, actionable steps</li>
        <li>Analyze business problems and develop solution strategies</li>
        <li>Customize best practices to fit your organization's unique needs</li>
        <li>Implement solutions effectively while managing risks and resistance</li>
        <li>Create measurable success metrics and track progress</li>
        <li>Document lessons learned and build organizational knowledge</li>
        <li>Present findings and recommendations to stakeholders</li>
        <li>Adapt strategies based on feedback and changing circumstances</li>
        <li>Leverage technology and tools to enhance practical implementation</li>
        <li>Build business cases and demonstrate ROI for initiatives</li>
      </ul>
      
      <p>These practical examples demonstrate that the concepts you're learning aren't theoretical — they work in real business environments. As you progress in your career, you'll face situations similar to these cases. This module prepares you to recognize them and apply appropriate solutions.</p>`,
      quiz: [
        { q: "What is the primary benefit of studying case studies?", options: ["A) Entertainment", "B) Learning from real situations and proven solutions", "C) Memorizing facts", "D) Avoiding work"], answer: 1 },
        { q: "How should theory be applied in practice?", options: ["A) Never", "B) With rigid rules only", "C) Adapted thoughtfully to specific contexts and situations", "D) Only by senior management"], answer: 2 },
        { q: "Which element is NOT typically part of a practical application scenario?", options: ["A) Problem identification", "B) Solution implementation", "C) Random guessing", "D) Results measurement"], answer: 2 },
        { q: "Why are real organizational examples important?", options: ["A) They're not", "B) They demonstrate feasibility and provide actionable insights", "C) To confuse learners", "D) To discourage innovation"], answer: 1 },
        { q: "How do you adapt case study lessons to your own work?", options: ["A) Copy everything exactly", "B) Ignore them completely", "C) Analyze context and adapt relevant principles to your situation", "D) Only follow if management orders it"], answer: 2 }
      ]
    },
    {
      title: "Module 4: Standards, Compliance & Best Practices",
      content: `<h3>Industry Standards & Regulatory Requirements in ${courseTitle}</h3>
      <p>Every professional field operates within a framework of standards, regulations, and compliance requirements. Understanding and adhering to these is not optional — it's essential for professional credibility and legal compliance.</p>
      
      <h4>Key Standards & Regulations:</h4>
      <ul>
        <li><strong>Regulatory Compliance</strong> - Government regulations and legal requirements specific to your industry</li>
        <li><strong>Industry Standards</strong> - Established norms and benchmarks that define quality and professionalism</li>
        <li><strong>Ethical Guidelines</strong> - Code of conduct and ethical principles for professional behavior</li>
        <li><strong>Safety & Risk Management</strong> - Protocols to protect people, data, and organizational assets</li>
        <li><strong>Documentation & Record-Keeping</strong> - Proper procedures for maintaining records and evidence of compliance</li>
      </ul>
      
      <h4>Compliance Best Practices:</h4>
      <p>Compliance isn't something to resent — it's a foundation for trust and excellence. Organizations that maintain high compliance standards:</p>
      <ul>
        <li>Build stronger reputation and client confidence</li>
        <li>Reduce legal and financial risks</li>
        <li>Create safer, more professional work environments</li>
        <li>Establish consistent operational procedures</li>
        <li>Enable better decision-making and accountability</li>
      </ul>
      
      <h4>What You'll Learn:</h4>
      <ul>
        <li>Identify applicable regulations, standards, and policies in your industry</li>
        <li>Interpret compliance requirements and their implications for daily work</li>
        <li>Create and maintain proper documentation and records</li>
        <li>Develop compliance checklists and audit procedures</li>
        <li>Recognize risks and implement preventive controls</li>
        <li>Train team members on compliance standards and expectations</li>
        <li>Respond appropriately to compliance violations or gaps</li>
        <li>Build compliance into workflows and processes proactively</li>
        <li>Communicate compliance standards to stakeholders</li>
        <li>Stay updated on regulatory changes affecting your field</li>
      </ul>
      
      <p>Throughout your career, you'll encounter situations where standards and regulations apply. This module ensures you understand not just the "what" of compliance, but the "why" — so you become an advocate for best practices in your organization.</p>`,
      quiz: [
        { q: "Why are industry standards important in ${courseTitle}?", options: ["A) They're restrictive", "B) They define quality benchmarks and professional norms", "C) They don't matter", "D) Only for large companies"], answer: 1 },
        { q: "What is the primary purpose of compliance regulations?", options: ["A) To make work harder", "B) To protect people, assets, and organizational integrity", "C) To waste time", "D) To favor certain companies"], answer: 1 },
        { q: "How should you respond when regulations seem inconvenient?", options: ["A) Ignore them", "B) Follow them reluctantly", "C) Understand their purpose and follow as best practice", "D) Complain to management"], answer: 2 },
        { q: "What benefit does proper documentation provide?", options: ["A) No benefit", "B) Creates busywork", "C) Evidence of compliance, accountability, and professional standards", "D) Only for audits"], answer: 2 },
        { q: "How do high compliance standards affect organizational culture?", options: ["A) Negatively", "B) Builds trust, safety, and professional excellence", "C) No effect", "D) Only matters to executives"], answer: 1 }
      ]
    },
    {
      title: "Module 5: Advanced Concepts & Professional Development",
      content: `<h3>Advanced Topics & Continuing Professional Growth in ${courseTitle}</h3>
      <p>As you master the fundamentals of ${courseTitle}, it's time to explore advanced concepts that will set you apart as a true professional. This module also addresses your long-term career development and continuous learning.</p>
      
      <h4>Advanced Concepts:</h4>
      <ul>
        <li><strong>Strategic Thinking</strong> - Moving beyond day-to-day operations to long-term planning</li>
        <li><strong>Leadership & Influence</strong> - Leading teams and driving organizational change</li>
        <li><strong>Data Analytics & Decision-Making</strong> - Using data to inform better decisions</li>
        <li><strong>Innovation & Problem-Solving</strong> - Developing creative solutions to complex challenges</li>
        <li><strong>Professional Networking & Mentorship</strong> - Building relationships and supporting others' growth</li>
      </ul>
      
      <h4>Continuing Professional Development:</h4>
      <p>Your learning doesn't end with this certification. The best professionals understand that:</p>
      <ul>
        <li>Industries constantly evolve with new technologies and methods</li>
        <li>Staying current requires ongoing education and skill development</li>
        <li>Mentorship and peer learning accelerate professional growth</li>
        <li>Advanced certifications open new career opportunities</li>
        <li>Contributing to your field benefits everyone</li>
      </ul>
      
      <h4>What You'll Learn:</h4>
      <ul>
        <li>Develop strategic vision and long-term planning capabilities</li>
        <li>Lead teams effectively and influence organizational decisions</li>
        <li>Use data analysis to drive insights and business intelligence</li>
        <li>Cultivate creative thinking and innovative problem-solving skills</li>
        <li>Navigate complex, ambiguous business challenges with confidence</li>
        <li>Build and leverage professional networks for career growth</li>
        <li>Mentor junior colleagues and contribute to organizational learning</li>
        <li>Identify and pursue advanced certifications and specializations</li>
        <li>Stay informed about industry trends and emerging technologies</li>
        <li>Design your personal development plan for long-term career success</li>
        <li>Contribute thought leadership and expertise to your field</li>
        <li>Balance career advancement with personal fulfillment and values</li>
      </ul>
      
      <h4>Your Path Forward:</h4>
      <p>By completing this course, you've demonstrated commitment to professional excellence. The principles, practices, and knowledge you've gained form the foundation for a rewarding career in ${courseTitle}. Continue to learn, stay curious, challenge yourself, and help others grow. This is how industries advance and professionals thrive.</p>`,
      quiz: [
        { q: "What distinguishes advanced professionals from entry-level practitioners?", options: ["A) Years employed only", "B) Strategic thinking and continuous learning approach", "C) Job title alone", "D) Personal preferences"], answer: 1 },
        { q: "Why is continuous professional development important?", options: ["A) It's not", "B) Industries and technologies constantly evolve, requiring ongoing learning", "C) Only if you want management positions", "D) Only required by law"], answer: 1 },
        { q: "How can you stay current in your field?", options: ["A) Stop learning after certification", "B) Only attend annual conferences", "C) Pursue ongoing education, networking, and advanced certifications", "D) Hope things don't change"], answer: 2 },
        { q: "What role does mentorship play in professional growth?", options: ["A) No role", "B) Only for struggling professionals", "C) Critical for accelerated learning and career development", "D) Only for new hires"], answer: 2 },
        { q: "How should you approach your career progression?", options: ["A) Wait for promotions", "B) Actively invest in learning, build relationships, and seek challenges", "C) Only do what's required", "D) Focus only on salary"], answer: 1 }
      ]
    }
  ];
}

/* =============================================
   Generic placeholder exam bank — 20 multiple
   choice questions per course. Replace the
   "questions" array contents with your real exam
   questions later; keep the same shape:
   { q: "...", options: ["A","B","C","D"], answer: 0 }
   (answer = index of the correct option)
============================================= */
function getExamFor(courseTitle) {
  const questions = [];
  for (let i = 1; i <= 20; i++) {
    questions.push({
      q: `Sample question ${i} for "${courseTitle}". Replace this with a real exam question.`,
      options: [
        "Replace with correct answer",
        "Replace with distractor option B",
        "Replace with distractor option C",
        "Replace with distractor option D"
      ],
      correct: 0
    });
  }
  return questions;
}

const normalizeCertificateCode = (code) => {
  return (code || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
};

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => resolve(img);
  img.onerror = (event) => reject(new Error(`Failed to load image: ${src}`));
  img.src = src;
});

const drawWrappedText = (ctx, text, x, y, maxWidth, lineHeight) => {
  const words = text.split(" ");
  let line = "";
  const lines = [];
  for (const word of words) {
    const testLine = line ? `${line} ${word}` : word;
    if (ctx.measureText(testLine).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = testLine;
    }
  }
  if (line) lines.push(line);
  lines.forEach((lineText, index) => {
    ctx.fillText(lineText, x, y + index * lineHeight);
  });
};

const generateCertificateOverlayImage = async (record) => {
  const image = await loadImage("cert.png");
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Unable to create canvas context");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const nameText = record.name || "Recipient Name";
  const courseText = record.course ? `has successfully completed ${record.course}` : "has successfully completed the program";
  ctx.fillStyle = "#0f1e43";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const nameFontSize = Math.max(44, Math.floor(canvas.width * 0.05));
  ctx.font = `700 ${nameFontSize}px Montserrat, Arial, sans-serif`;
  const nameY = canvas.height * 0.53;
  drawWrappedText(ctx, nameText, canvas.width / 2, nameY, canvas.width * 0.78, nameFontSize * 1.1);
  const courseFontSize = Math.max(22, Math.floor(canvas.width * 0.024));
  ctx.font = `600 ${courseFontSize}px Montserrat, Arial, sans-serif`;
  drawWrappedText(ctx, courseText, canvas.width / 2, nameY + nameFontSize * 1.9, canvas.width * 0.82, courseFontSize * 1.2);
  return canvas.toDataURL("image/png");
};

const generateCertificateImageFromGemini = async (record) => {
  if (!GEMINI_IMAGE_API_KEY) {
    throw new Error("Gemini API key is not configured.");
  }
  const nameText = record.name || "Recipient Name";
  const courseText = record.course ? `has successfully completed ${record.course}` : "has successfully completed the program";
  const prompt = `Edit this certificate template so the recipient name reads \"${nameText}\" and the course line reads \"${courseText}\" while keeping the original design, colors, borders, and layout exactly the same.`;
  const templateResponse = await fetch("cert.png");
  if (!templateResponse.ok) {
    throw new Error("Unable to load certificate template for Gemini image edit.");
  }
  const templateBlob = await templateResponse.blob();
  const formData = new FormData();
  formData.append("model", GEMINI_IMAGE_MODEL);
  formData.append("prompt", prompt);
  formData.append("size", "1024x768");
  formData.append("response_format", "b64_json");
  formData.append("image[]", templateBlob, "cert.png");
  const response = await fetch("https://api.openai.com/v1/images/edits", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${GEMINI_IMAGE_API_KEY}`
    },
    body: formData
  });
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gemini image edit failed: ${response.status} ${errorText}`);
  }
  const result = await response.json();
  const b64 = result?.data?.[0]?.b64_json;
  if (!b64) {
    throw new Error("Gemini image edit returned no image data.");
  }
  return `data:image/png;base64,${b64}`;
};

const getCertificateImageUrl = async (record) => {
  try {
    return await generateCertificateImageFromGemini(record);
  } catch (error) {
    console.warn("Gemini certificate image generation failed, using local overlay fallback.", error);
    return await generateCertificateOverlayImage(record);
  }
};

/* =============================================
   Firestore-backed certificates (replaces old
   localStorage "bhf_certificate_records"). Certificates
   now live in the cloud so a certificate issued on one
   device can be verified from any device, by anyone.
============================================= */
let certificatesCache = [];
let resolveCertificatesReady;
const certificatesReadyPromise = new Promise((resolve) => {
  resolveCertificatesReady = resolve;
});

const loadCertificatesCache = async () => {
  try {
    const snapshot = await getDocs(collection(db, "certificates"));
    certificatesCache = snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
  } catch (error) {
    console.error("Failed to load certificates from Firestore", error);
    certificatesCache = [];
  } finally {
    resolveCertificatesReady();
  }
};

// Synchronous read from the in-memory cache — used by pages (dashboard,
// course player) that already have the certificate list loaded at bootstrap.
const getCertificates = () => certificatesCache;

const findCertificateRecord = (code) => {
  const normalized = normalizeCertificateCode(code);
  return certificatesCache.find((cert) => cert.code === normalized) || null;
};

const findUserCertificate = (email, course) => {
  const normalizedEmail = (email || "").trim().toLowerCase();
  return certificatesCache.find((cert) => cert.email.toLowerCase() === normalizedEmail && cert.course === course) || null;
};

const getUserCertificates = (email) => {
  const normalizedEmail = (email || "").trim().toLowerCase();
  return certificatesCache.filter((cert) => cert.email.toLowerCase() === normalizedEmail);
};

const generateCertificateCode = () => {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let randomPart = "";
  for (let i = 0; i < 13; i++) {
    randomPart += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `BHF${randomPart}`;
};

// Writes the certificate to Firestore so it's visible from any device,
// then refreshes the local cache and returns the saved record.
const createCertificateFor = async ({ name, course, email, score, total, validityDays = 365 }) => {
  const date = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const issuedAt = new Date();
  const expiryDate = new Date(issuedAt);
  expiryDate.setDate(expiryDate.getDate() + Number(validityDays || 365));
  const expiryLabel = expiryDate.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const code = generateCertificateCode();
  const certificate = {
    code,
    name,
    course,
    email,
    score,
    total,
    date,
    expiryDate: expiryLabel,
    expiresAt: expiryDate.toISOString(),
    valid: true,
    issuedAt: issuedAt.toISOString()
  };
  await addDoc(collection(db, "certificates"), certificate);
  await loadCertificatesCache();
  createNotification("certificate", `${name} earned a certificate for "${course}"`).catch(() => {});
  return findCertificateRecord(code) || certificate;
};

// Live lookup straight from Firestore by code — used by the public "Verify
// Certificate" tool so it always reflects the source of truth (not just
// whatever this browser happened to have cached), regardless of which
// device or browser issued the certificate.
const fetchCertificateByCode = async (code) => {
  const normalized = normalizeCertificateCode(code);
  const q = query(collection(db, "certificates"), where("code", "==", normalized));
  const snapshot = await getDocs(q);
  if (snapshot.empty) return null;
  return { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
};

const getCertificateStatusText = (certificate) => {
  if (!certificate) return "Invalid certificate.";
  return certificate.valid ? "Active" : "Revoked";
};

/* =============================================
   Enrollments — Firestore-backed so the Admin Dashboard can
   see every learner's enrollment from any device (localStorage
   alone only reflects the browser that enrolled). Written
   alongside the existing localStorage record so nothing that
   already reads getEnrollments() needs to change.
============================================= */
let enrollmentsCache = [];

const loadEnrollmentsCache = async () => {
  try {
    const snapshot = await getDocs(collection(db, "enrollments"));
    enrollmentsCache = snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
  } catch (error) {
    console.error("Failed to load enrollments from Firestore", error);
    enrollmentsCache = [];
  }
  return enrollmentsCache;
};

const getEnrollmentRecords = () => enrollmentsCache;

/* =============================================
   Notifications — lightweight activity feed that powers the
   Admin Dashboard's Notifications panel (new enrollments,
   certificates earned, etc.)
============================================= */
let notificationsCache = [];

const loadNotificationsCache = async () => {
  try {
    const snapshot = await getDocs(collection(db, "notifications"));
    notificationsCache = snapshot.docs
      .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  } catch (error) {
    console.error("Failed to load notifications from Firestore", error);
    notificationsCache = [];
  }
  return notificationsCache;
};

const getNotificationRecords = () => notificationsCache;

const createNotification = async (type, message) => {
  try {
    await addDoc(collection(db, "notifications"), {
      type,
      message,
      read: false,
      createdAt: new Date().toISOString()
    });
  } catch (error) {
    console.error("Failed to create notification", error);
  }
};

const markNotificationRead = async (id) => {
  try {
    await updateDoc(doc(db, "notifications", id), { read: true });
  } catch (error) {
    console.error("Failed to mark notification read", error);
  }
};

const markAllNotificationsRead = async () => {
  const unread = notificationsCache.filter((n) => !n.read);
  await Promise.all(unread.map((n) => markNotificationRead(n.id)));
  await loadNotificationsCache();
};

// Writes a Firestore enrollment record (visible to the Admin Dashboard)
// and fires an "enrollment" notification. Safe to call fire-and-forget —
// it never throws, so it can't block the existing localStorage-based
// enrollment flow if Firestore is briefly unavailable.
const recordEnrollment = async ({ email, name, course, category }) => {
  try {
    await addDoc(collection(db, "enrollments"), {
      email: (email || "").toLowerCase(),
      name: name || (email ? email.split("@")[0] : "Learner"),
      course,
      category: category || "General",
      status: "in-progress",
      enrolledAt: new Date().toISOString()
    });
    await createNotification("enrollment", `${name || email} enrolled in "${course}"`);
  } catch (error) {
    console.error("Failed to record enrollment in Firestore", error);
  }
};

/* =============================================
   Exam schedule — admin-managed upcoming certification exam
   dates. Powers both the "Upcoming Exam" list and the Admin
   Dashboard calendar.
============================================= */
let examScheduleCache = [];

const loadExamScheduleCache = async () => {
  try {
    const snapshot = await getDocs(collection(db, "examSchedule"));
    examScheduleCache = snapshot.docs
      .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
      .sort((a, b) => new Date(a.examDate || 0) - new Date(b.examDate || 0));
  } catch (error) {
    console.error("Failed to load exam schedule from Firestore", error);
    examScheduleCache = [];
  }
  return examScheduleCache;
};

const getExamSchedule = () => examScheduleCache;

const addExamScheduleEntry = async (entry) => {
  await addDoc(collection(db, "examSchedule"), { ...entry, createdAt: new Date().toISOString() });
  await createNotification("exam", `Exam scheduled for "${entry.course}" on ${entry.examDate}`);
  await loadExamScheduleCache();
};

const removeExamScheduleEntry = async (id) => {
  await deleteDoc(doc(db, "examSchedule", id));
  await loadExamScheduleCache();
};

const getContentOverrides = () => {
  const stored = localStorage.getItem(CONTENT_STORE_KEY);
  let local = {};
  try {
    local = stored ? JSON.parse(stored) : {};
  } catch {
    local = {};
  }

  // Merge remote overrides (overridesCache) over local overrides so server
  // stored edits are authoritative across devices.
  const merged = { ...local };
  Object.entries(overridesCache || {}).forEach(([pageKey, selectors]) => {
    merged[pageKey] = merged[pageKey] || {};
    Object.entries(selectors || {}).forEach(([selector, entry]) => {
      merged[pageKey][selector] = { type: entry.type, value: entry.value };
    });
  });
  return merged;
};

const ADMIN_TEXT_TAGS = ["P", "SPAN", "H1", "H2", "H3", "H4", "H5", "H6", "DIV", "A", "LI", "STRONG", "EM"];
const ADMIN_IMAGE_TAGS = ["IMG"];
const BLOCKED_ADMIN_TAGS = ["HTML", "HEAD", "BODY", "SCRIPT", "STYLE", "NAV", "HEADER", "FOOTER", "FORM", "INPUT", "TEXTAREA", "SELECT", "OPTION", "BUTTON", "LABEL"];

const saveContentOverride = async (pageKey, selector, content, type = "text", options = {}) => {
  const overrides = getContentOverrides();
  overrides[pageKey] = overrides[pageKey] || {};
  overrides[pageKey][selector] = { type, value: content };
  localStorage.setItem(CONTENT_STORE_KEY, JSON.stringify(overrides));
  if (options.skipRemote) return { synced: false, reason: "skipped" };
  try {
    if (isAdminOrInstructor()) {
      await saveRemoteOverride(pageKey, selector, { type, value: content });
      return { synced: true };
    }
    // Not signed in as admin/instructor: this edit only lives in this
    // browser's local storage. It will NOT show up on other devices/
    // browsers, and will be lost if this browser's storage is cleared.
    return { synced: false, reason: "not-signed-in" };
  } catch (err) {
    console.error('Remote override save failed', err);
    return { synced: false, reason: "error", error: err };
  }
};

const clearContentOverride = (pageKey, selector, options = {}) => {
  const overrides = getContentOverrides();
  if (!overrides[pageKey]) return;
  delete overrides[pageKey][selector];
  if (Object.keys(overrides[pageKey]).length === 0) {
    delete overrides[pageKey];
  }
  localStorage.setItem(CONTENT_STORE_KEY, JSON.stringify(overrides));
  if (options.skipRemote) return;
  try {
    if (isAdminOrInstructor()) {
      removeRemoteOverride(pageKey, selector).catch((err) => {
        console.error('Remote override remove failed', err);
      });
    }
  } catch (err) {
    console.error('clearContentOverride remote branch failed', err);
  }
};

const applyContentOverrides = (pageKey) => {
  if (pageKey === "admin") return;
  const overrides = getContentOverrides();
  const globalOverrides = overrides['global'] || {};
  const defaultOverrides = overrides[pageKey] || {};
  // The homepage also picks up overrides saved from the "Verify" section
  // (which lives on this same page) and from Browse Programs, so an
  // instructor's edits to the Programs Overview teaser cards - which the
  // homepage and Browse Programs share - stay in sync between both pages.
  const extraOverrides = pageKey === "home" ? { ...(overrides["verify"] || {}), ...(overrides["programs"] || {}) } : {};
  const pageOverrides = { ...globalOverrides, ...defaultOverrides, ...extraOverrides };

  Object.entries(pageOverrides).forEach(([selector, entry]) => {
    try {
      const elements = document.querySelectorAll(selector);
      elements.forEach((element) => {
        if (!element) return;
        if (entry && typeof entry === "object") {
          if (entry.type === "image" && element.tagName === "IMG") {
            element.src = entry.value;
          } else if (entry.type === "text" && ADMIN_TEXT_TAGS.includes(element.tagName)) {
            element.textContent = entry.value;
          } else if (entry.type === "position") {
            try {
              const pos = JSON.parse(entry.value || "{}");
              const x = Number(pos.x) || 0;
              const y = Number(pos.y) || 0;
              element.style.transform = (x || y) ? `translate(${x}px, ${y}px)` : "";
            } catch (err) {
              console.warn("Invalid position override value", err);
            }
          } else if (entry.type === "size") {
            try {
              const size = JSON.parse(entry.value || "{}");
              if (size.width) element.style.width = `${Number(size.width)}px`;
              if (size.height) element.style.height = `${Number(size.height)}px`;
              if (element.tagName === "IMG") element.style.objectFit = "cover";
            } catch (err) {
              console.warn("Invalid size override value", err);
            }
          }
        }
      });
    } catch (error) {
      console.warn(`Skipped invalid override selector: ${selector}`, error);
    }
  });
};

const isValidImageUrl = (url) => {
  try {
    const parsed = new URL(url, window.location.href);
    return ["http:", "https:", "data:"].includes(parsed.protocol);
  } catch {
    return false;
  }
};

const isSafeAdminElement = (element) => {
  if (!element) return false;
  const tag = element.tagName;
  if (BLOCKED_ADMIN_TAGS.includes(tag)) return false;
  return ADMIN_TEXT_TAGS.includes(tag) || ADMIN_IMAGE_TAGS.includes(tag);
};


// Safe HTML escaper used across the app. Defined at module top-level so it
// can be used by any function before later code blocks run.
const escapeHtml = (str) =>
  String(str ?? "").replace(/[&<>\"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));


const isAdmin = () => currentUser?.role === "admin";
const isInstructor = () => currentUser?.role === "instructor";
const isAdminOrInstructor = () => isAdmin() || isInstructor();
const getPortalHref = (role) => (role === "admin" ? "admin.html" : role === "instructor" ? "instructor.html" : "dashboard.html");

// Used specifically right after a login/signup (and when someone revisits
// the login/signup page while already authenticated). Regular users land
// on the public Home page instead of their internal dashboard; admins and
// instructors still go to their own portals since those aren't "profile" pages.
const getPostAuthHref = (role) => (role === "admin" ? "admin.html" : role === "instructor" ? "instructor.html" : "index.html");

const getAuth = () => currentUser;

// Finds (or creates) the two stable sub-groups inside .nav-links:
// - .nav-main-links holds the page links (Home/Programs/Verify, etc.) and
//   never changes width based on auth state.
// - .nav-account-links holds Login/user-pill/Logout and is pinned to the
//   far right via margin-left:auto, so it can resize freely without
//   shifting the page links next to the logo.
const getNavGroups = (nav) => {
  let mainWrap = nav.querySelector('.nav-main-links');
  let accountWrap = nav.querySelector('.nav-account-links');
  if (!mainWrap) {
    mainWrap = document.createElement('div');
    mainWrap.className = 'nav-main-links';
    nav.insertBefore(mainWrap, nav.firstChild);
  }
  if (!accountWrap) {
    accountWrap = document.createElement('div');
    accountWrap.className = 'nav-account-links';
    nav.appendChild(accountWrap);
  }
  return { mainWrap, accountWrap };
};

const renderAdminHeaderNav = () => {
  const nav = document.querySelector(".nav-links");
  if (!nav) return;

  const auth = getAuth();
  const logoutLink = document.getElementById("logout-button");
  const userLabel = auth?.name ? auth.name.split(" ")[0] : "Account";
  const authHref = getPortalHref(auth?.role);
  const navLinks = [
    { href: "index.html", text: "Home" },
    { href: "programs.html", text: "Programs" },
    { href: "index.html#verify", text: "Verify" }
  ];

  const { mainWrap, accountWrap } = getNavGroups(nav);

  mainWrap.innerHTML = "";
  navLinks.forEach(({ href, text }) => {
    const link = document.createElement("a");
    link.href = href;
    link.textContent = text;
    mainWrap.appendChild(link);
  });

  accountWrap.innerHTML = "";
  const authLink = document.createElement('a');
  authLink.href = auth ? authHref : 'login.html';
  authLink.id = 'nav-auth-link';
  authLink.className = 'login-link';
  if (auth) {
    const photoUrl = auth?.photoURL || getStoredProfilePhoto(auth?.uid) || null;
    const initials = (auth?.name || userLabel || 'U').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'U';
    authLink.innerHTML = `
      <span class="nav-user-pill">
        <span class="nav-user-avatar" style="background-image:${photoUrl ? `url('${photoUrl}')` : 'none'};${photoUrl ? 'background-size: cover; background-position: center;' : ''}">${photoUrl ? '' : initials}</span>
        <span>${userLabel}</span>
      </span>
    `;
  } else {
    authLink.textContent = 'Login';
  }
  accountWrap.appendChild(authLink);

  if (logoutLink) {
    logoutLink.classList.add("btn", "btn-secondary");
    accountWrap.appendChild(logoutLink);
  }
};

const renderPublicHeaderNav = () => {
  const nav = document.querySelector('.nav-links');
  if (!nav) return;
  const auth = getAuth();
  const logoutLink = document.getElementById('logout-button');
  const userLabel = auth?.name ? auth.name.split(' ')[0] : 'Login';
  const authHref = getPortalHref(auth?.role);
  const navLinks = [
    { href: 'index.html', text: 'Home' },
    { href: 'programs.html', text: 'Programs' },
    { href: 'index.html#verify', text: 'Verify' }
  ];

  const { mainWrap, accountWrap } = getNavGroups(nav);

  mainWrap.innerHTML = '';
  navLinks.forEach(({ href, text }) => {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = text;
    mainWrap.appendChild(link);
  });

  // Show a user account link so logged-in users can go to their page.
  accountWrap.innerHTML = '';
  const authLink = document.createElement('a');
  authLink.href = auth ? authHref : 'login.html';
  authLink.id = 'nav-auth-link';
  authLink.className = 'login-link';
  if (auth) {
    const photoUrl = auth?.photoURL || getStoredProfilePhoto(auth?.uid) || null;
    const initials = (auth?.name || userLabel || 'U').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'U';
    authLink.innerHTML = `
      <span class="nav-user-pill">
        <span class="nav-user-avatar" style="background-image:${photoUrl ? `url('${photoUrl}')` : 'none'};${photoUrl ? 'background-size: cover; background-position: center;' : ''}">${photoUrl ? '' : initials}</span>
        <span>${userLabel}</span>
      </span>
    `;
  } else {
    authLink.textContent = 'Login';
  }
  accountWrap.appendChild(authLink);

  if (logoutLink) {
    logoutLink.classList.add('btn', 'btn-secondary');
    accountWrap.appendChild(logoutLink);
  }
};

const ensureAdminLink = () => {
  if (isAdminOrInstructor()) {
    renderAdminHeaderNav();
  }
};

const AUTH_ERROR_MESSAGES = {
  "auth/invalid-credential": "Incorrect email or password. Please try again.",
  "auth/invalid-email": "Please enter a valid email address.",
  "auth/user-disabled": "This account has been disabled. Please contact the academy office.",
  "auth/user-not-found": "This email is not registered yet. Please create an account first.",
  "auth/wrong-password": "Incorrect password entered. Please try again.",
  "auth/email-already-in-use": "An account with this email already exists. Please log in instead.",
  "auth/weak-password": "Password must be at least 6 characters long.",
  "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
  "auth/network-request-failed": "Network error. Please check your connection and try again."
};

const describeAuthError = (error) => AUTH_ERROR_MESSAGES[error?.code] || "Something went wrong. Please try again.";

window.handleLogin = async (event) => {
  event.preventDefault();
  const note = document.getElementById("login-note");
  const submitButton = event.target?.querySelector('button[type="submit"]');
  const email = document.getElementById("email")?.value.trim().toLowerCase() || "";
  const password = document.getElementById("password")?.value || "";

  const banner = document.getElementById("login-banner");
  clearBannerMessage(banner);
  if (note) {
    note.textContent = "";
    note.className = "form-note";
  }

  if (!validateGmail(email)) {
    const message = "Please enter a valid email address.";
    setFormNote(note, message, "error");
    setBannerMessage(banner, message, "error");
    return false;
  }

  if (password.length < 6) {
    const message = "Password must be at least 6 characters long.";
    setFormNote(note, message, "error");
    setBannerMessage(banner, message, "error");
    return false;
  }

  if (submitButton) submitButton.disabled = true;

  try {
    const credential = await signInWithEmailAndPassword(auth, email, password);
    const instructorProfile = email === ADMIN_EMAIL ? null : await getInstructorProfile(credential.user.uid);
    const role = email === ADMIN_EMAIL ? "admin" : (instructorProfile && instructorProfile.active !== false ? "instructor" : "user");
    const successMessage = "Login successful. Redirecting to your dashboard...";
    setFormNote(note, successMessage, "success");
    setBannerMessage(banner, successMessage, "success");

    window.setTimeout(() => {
      window.location.href = getPostAuthHref(role);
    }, 600);
  } catch (error) {
    const message = describeAuthError(error);
    setFormNote(note, message, "error");
    setBannerMessage(banner, message, "error");
    notifyUser(message, note);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }

  return false;
};

const bindLoginForm = () => {
  const form = document.getElementById("login-form");
  if (!form || form.dataset.bound === "true") return;

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (typeof window.handleLogin === "function") {
      window.handleLogin(event);
    } else {
      const note = document.getElementById("login-note");
      setFormNote(note, "Login is temporarily unavailable. Please refresh and try again.");
    }
  });

  form.dataset.bound = "true";
};

const bindSignupForm = () => {
  const form = document.getElementById("signup-form");
  if (!form || form.dataset.bound === "true") return;

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (typeof window.handleSignup === "function") {
      window.handleSignup(event);
    } else {
      const note = document.getElementById("signup-note");
      setFormNote(note, "Registration is temporarily unavailable. Please refresh and try again.");
    }
  });

  form.dataset.bound = "true";
};

const bindLogoutButtons = () => {
  const buttons = document.querySelectorAll('#logout-button, [data-action="logout"], .logout-button');
  buttons.forEach((button) => {
    if (button.dataset.bound === "true") return;

    button.addEventListener("click", async (event) => {
      event.preventDefault();
      await signOut(auth);
      window.location.href = "login.html";
    });

    button.dataset.bound = "true";
  });
};

const setFormNote = (noteElement, message, type = "error") => {
  if (!noteElement) return;
  noteElement.textContent = message;
  noteElement.className = `form-note ${type === "success" ? "success" : "error"}`;
  noteElement.style.color = type === "success" ? "#114b88" : "#b33a3a";
};

const setBannerMessage = (bannerElement, message, type = "error") => {
  if (!bannerElement) return;
  bannerElement.textContent = message || "";
  bannerElement.className = `auth-alert ${message ? type : ""}`.trim();
  bannerElement.style.display = message ? "block" : "none";
  if (message) {
    bannerElement.removeAttribute("hidden");
    bannerElement.scrollIntoView({ behavior: "smooth", block: "center" });
  } else {
    bannerElement.setAttribute("hidden", "");
  }
};

const clearBannerMessage = (bannerElement) => {
  if (!bannerElement) return;
  bannerElement.textContent = "";
  bannerElement.className = "auth-alert";
  bannerElement.style.display = "none";
  bannerElement.setAttribute("hidden", "");
};

const validateGmail = (email) => {
  if (!email || typeof email !== "string") return false;
  const normalized = email.trim().toLowerCase();
  // Accept any valid email format or admin email
  const emailRegex = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
  return emailRegex.test(normalized);
};

const ensureToastContainer = () => {
  let wrapper = document.getElementById("bhf-toast-wrapper");
  if (wrapper) return wrapper;
  wrapper = document.createElement("div");
  wrapper.id = "bhf-toast-wrapper";
  wrapper.className = "toast-wrapper";
  document.body.appendChild(wrapper);
  return wrapper;
};

const showToast = (message, type = "info") => {
  const wrapper = ensureToastContainer();
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  wrapper.appendChild(toast);
  window.setTimeout(() => {
    toast.classList.add("toast-hide");
    window.setTimeout(() => toast.remove(), 300);
  }, 4200);
  toast.addEventListener("click", () => toast.remove());
};

const sendBrowserNotification = (title, body) => {
  if (!("Notification" in window)) return false;

  const show = () => {
    try {
      new Notification(title, {
        body,
        requireInteraction: true
      });
      return true;
    } catch (err) {
      console.warn("Notification failed", err);
      return false;
    }
  };

  if (Notification.permission === "granted") {
    return show();
  }

  if (Notification.permission !== "denied") {
    Notification.requestPermission().then((permission) => {
      if (permission === "granted") {
        show();
      }
    });
  }

  return false;
};

const notifyUser = (message, noteElement = null) => {
  const sent = sendBrowserNotification("BHF Certification Academy", message);
  showToast(message, "error");
  if (!sent && noteElement) {
    setFormNote(noteElement, message, "error");
  }
};

const requestNotificationPermission = () => {
  if (!("Notification" in window) || Notification.permission !== "default") return;
  Notification.requestPermission();
};

const clearAuth = async () => {
  await signOut(auth);
  // Clear immediately rather than waiting for onAuthStateChanged to fire,
  // so a logout can never leave a stale cached profile behind.
  saveLastUserSnapshot(null);
};

const isAuthenticated = () => {
  return Boolean(getAuth());
};

window.handleLogout = async () => {
  await clearAuth();
  window.location.href = "login.html";
};

/* FIX: the generic handler was matching the hero "Login to Portal" button
   (via .login-link) and overwriting its href BEFORE the home-page-specific
   code below could find it by href="login.html" — so the custom
   "My Dashboard" / "Admin Panel" label never showed. The hero button now
   has its own id (#hero-portal-btn) and is excluded here so the home block
   can fully control its text/href instead. */
const updateHeaderAuthLink = () => {
  const auth = getAuth();
  const authLink = document.getElementById("nav-auth-link");
  let navUserPill = document.querySelector(".nav-user-pill");
  const navUserName = navUserPill?.querySelector(".nav-user-name");
  const navUserAvatar = navUserPill?.querySelector(".nav-user-avatar");
  const logoutLink = document.getElementById("logout-button");
  const loginLinks = Array.from(
    document.querySelectorAll('a.login-link:not(#logout-button):not(#hero-portal-btn)')
  );
  const redirectPage = getPortalHref(auth?.role);
  const userLabel = auth && auth.name ? auth.name.split(" ")[0] : auth ? (auth.role === "admin" ? "Admin" : auth.role === "instructor" ? "Instructor" : "Dashboard") : "Login";
  const userInitial = auth && auth.name ? auth.name.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase() : "U";

  if (authLink) {
    authLink.href = auth ? redirectPage : "login.html";
    if (!auth || !navUserPill) {
      authLink.textContent = auth ? userLabel : "Login";
    }
  }

  // If a nav user pill doesn't exist, create one so the avatar can be shown.
  if (!navUserPill && auth) {
    const navLinks = document.querySelector('.nav-account-links') || document.querySelector('.nav-links');
    if (navLinks) {
      navUserPill = document.createElement('span');
      navUserPill.className = 'nav-user-pill';
      // Insert before the auth link if present, otherwise append
      const authAnchor = document.getElementById('nav-auth-link');
      if (authAnchor && authAnchor.parentElement === navLinks) {
        navLinks.insertBefore(navUserPill, authAnchor);
      } else {
        navLinks.appendChild(navUserPill);
      }
    }
  }

  if (navUserPill) {
    if (!auth) {
      navUserPill.style.display = "none";
    } else {
      // Enforce a minimal, static header user pill: avatar + name only.
      const photoUrl = auth?.photoURL || getStoredProfilePhoto(auth?.uid) || null;
      const initials = userInitial;
      navUserPill.style.display = "inline-flex";
      navUserPill.innerHTML = `
        <span class="nav-user-avatar" style="background-image:${photoUrl ? `url('${photoUrl}')` : 'none'};${photoUrl ? 'background-size: cover; background-position: center;' : ''}">${photoUrl ? '' : initials}</span>
        <span class="nav-user-name">${userLabel}</span>
      `;
      // Make sure there are no action buttons or extra elements inside the pill
      // (this removes any previously-inserted achievement/action buttons)
      navUserPill.querySelectorAll('button, a.btn, [data-modal], [data-action]').forEach((el) => el.remove());
      const onlyAvatar = navUserPill.querySelector('.nav-user-avatar');
      if (onlyAvatar && photoUrl) {
        onlyAvatar.style.backgroundImage = `url('${photoUrl}')`;
        onlyAvatar.style.backgroundSize = 'cover';
        onlyAvatar.style.backgroundPosition = 'center';
        onlyAvatar.style.color = 'transparent';
      }
    }
  }

  loginLinks.forEach((link) => {
    if (!auth) {
      link.href = "login.html";
      link.textContent = "Login";
    } else {
      link.href = redirectPage;
      link.textContent = userLabel;
    }
  });

  if (logoutLink) {
    logoutLink.style.display = auth ? "inline-flex" : "none";
  }

  // Render admin-specific navigation only for admin users; otherwise render
  // the public navigation that does not include Add/Manage course links.
  if (isAdminOrInstructor()) {
    renderAdminHeaderNav();
  } else {
    renderPublicHeaderNav();
  }
};

window.handleSignup = async (event) => {
  event.preventDefault();
  const note = document.getElementById("signup-note");
  const submitButton = event.target?.querySelector('button[type="submit"]');
  const name = document.getElementById("fullname")?.value.trim() || "";
  const email = document.getElementById("email")?.value.trim().toLowerCase() || "";
  const password = document.getElementById("password")?.value || "";
  const confirm = document.getElementById("confirm-password")?.value || "";

  const banner = document.getElementById("signup-banner");
  clearBannerMessage(banner);
  if (note) {
    note.textContent = "";
    note.className = "form-note";
  }

  if (!name) {
    const message = "Please enter your full name.";
    setFormNote(note, message, "error");
    setBannerMessage(banner, message, "error");
    return false;
  }

  if (!validateGmail(email)) {
    const message = "Please register with a valid Gmail address ending in @gmail.com.";
    setFormNote(note, message, "error");
    setBannerMessage(banner, message, "error");
    return false;
  }

  if (email === "admin@bhf.com") {
    const message = "This email is reserved for admin access only. Use a Gmail address to register.";
    setFormNote(note, message, "error");
    setBannerMessage(banner, message, "error");
    return false;
  }

  if (password.length < 6) {
    const message = "Password must be at least 6 characters long.";
    setFormNote(note, message, "error");
    setBannerMessage(banner, message, "error");
    return false;
  }

  if (password !== confirm) {
    const message = "Passwords do not match. Please try again.";
    setFormNote(note, message, "error");
    setBannerMessage(banner, message, "error");
    return false;
  }

  if (submitButton) submitButton.disabled = true;

  try {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(credential.user, { displayName: name });

    // Explicitly await the "users" profile write here instead of relying on
    // the fire-and-forget call inside onAuthStateChanged. Without this, the
    // redirect below can navigate away before that write finishes, which
    // silently drops the doc the admin dashboard needs to count this user.
    await syncUserProfile(credential.user, "user", name);

    const successMessage = "Account created successfully. Redirecting to your dashboard...";
    setFormNote(note, successMessage, "success");
    setBannerMessage(banner, successMessage, "success");
    window.setTimeout(() => {
      window.location.href = "index.html";
    }, 800);
  } catch (error) {
    const message = describeAuthError(error);
    setFormNote(note, message, "error");
    setBannerMessage(banner, message, "error");
  } finally {
    if (submitButton) submitButton.disabled = false;
  }

  return false;
};

/* =============================================
   Backward-compat globals
   script.js used to be a classic (non-module) script,
   so its top-level consts/functions were implicitly
   visible to every other inline <script> on the page
   (course-detail.html, programs.html, etc.). Now that
   it's an ES module for Firebase imports, nothing
   leaks out automatically — so anything those other
   inline scripts still call has to be attached to
   window explicitly here.
============================================= */
window.getAuth = getAuth;
window.isAdmin = isAdmin;
window.isInstructor = isInstructor;
window.isAdminOrInstructor = isAdminOrInstructor;
window.getPortalHref = getPortalHref;
window.getInstructors = getInstructors;
window.loadInstructorsCache = loadInstructorsCache;
window.createInstructorAccount = createInstructorAccount;
window.removeInstructorAccount = removeInstructorAccount;
window.isAuthenticated = isAuthenticated;
window.findSavedCourse = findSavedCourse;
window.getSavedCourses = getSavedCourses;
window.BHF_COURSES = BHF_COURSES;
window.mergeCoursesWithSaved = mergeCoursesWithSaved;
window.getCourseCatalog = getCourseCatalog;
window.getEnrollments = getEnrollments;
window.saveEnrollments = saveEnrollments;
window.getCourseAccessPayments = getCourseAccessPayments;
window.saveCourseAccessPayments = saveCourseAccessPayments;
window.hasPurchasedCourseAccess = hasPurchasedCourseAccess;
window.markCourseAccessPaid = markCourseAccessPaid;
window.canAccessCourse = canAccessCourse;
window.canAccessCertificate = canAccessCertificate;
window.courseRequiresPayment = courseRequiresPayment;
window.updateHeaderAuthLink = updateHeaderAuthLink;
window.normalizeCourseTitle = normalizeCourseTitle;
window.showToast = showToast;
window.authReadyPromise = authReadyPromise;
window.coursesReadyPromise = coursesReadyPromise;
window.ADMIN_EMAIL = ADMIN_EMAIL;
// Certificate helpers, exposed for course-detail.html's plain (non-module)
// inline script, which can't `import` from script.js directly.
window.createCertificateFor = createCertificateFor;
window.findUserCertificate = findUserCertificate;
window.getUserCertificates = getUserCertificates;
window.certificatesReadyPromise = certificatesReadyPromise;
window.applyCertificateTemplate = applyCertificateTemplate;

// Admin Dashboard data (Enrollees, Upcoming Exams, Calendar, Notifications),
// exposed for admin.html and programs.html's plain (non-module) scripts.
window.loadEnrollmentsCache = loadEnrollmentsCache;
window.getEnrollmentRecords = getEnrollmentRecords;
window.recordEnrollment = recordEnrollment;
window.loadNotificationsCache = loadNotificationsCache;
window.getNotificationRecords = getNotificationRecords;
window.createNotification = createNotification;
window.markNotificationRead = markNotificationRead;
window.markAllNotificationsRead = markAllNotificationsRead;
window.loadExamScheduleCache = loadExamScheduleCache;
window.getExamSchedule = getExamSchedule;
window.addExamScheduleEntry = addExamScheduleEntry;
window.removeExamScheduleEntry = removeExamScheduleEntry;

/* Certificate download and print functions */
window.downloadCertificate = async (elementId, fileName) => {
  const element = document.getElementById(elementId);
  if (!element) {
    alert("Certificate not found!");
    return;
  }

  try {
    const canvas = await html2canvas(element, {
      scale: 2,
      backgroundColor: "#ffffff",
      useCORS: true,
      allowTaint: true
    });

    if (window.jspdf && window.jspdf.jsPDF) {
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();
      const margin = 24;
      const ratio = canvas.width / canvas.height;
      let imgWidth = pdfWidth - margin * 2;
      let imgHeight = imgWidth / ratio;
      if (imgHeight > pdfHeight - margin * 2) {
        imgHeight = pdfHeight - margin * 2;
        imgWidth = imgHeight * ratio;
      }
      const x = (pdfWidth - imgWidth) / 2;
      const y = (pdfHeight - imgHeight) / 2;
      pdf.addImage(canvas.toDataURL("image/png"), "PNG", x, y, imgWidth, imgHeight);
      pdf.save(`${fileName || "Certificate"}.pdf`);
      showToast("Certificate downloaded successfully!", "success");
      return;
    }

    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `${fileName || "Certificate"}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast("Certificate downloaded successfully!", "success");
  } catch (error) {
    console.error("Download failed:", error);
    showToast("Failed to download certificate", "error");
  }
};

window.printCertificate = (elementId) => {
  const element = document.getElementById(elementId);
  if (!element) {
    alert("Certificate not found!");
    return;
  }

  const printWindow = window.open("", "", "height=800,width=1000");
  printWindow.document.write("<html><head><title>Print Certificate</title>");
  printWindow.document.write("<style>");
  printWindow.document.write("body { margin: 0; padding: 20px; }");
  printWindow.document.write("@media print { body { margin: 0; padding: 0; } }");
  printWindow.document.write("</style></head><body>");
  printWindow.document.write(element.innerHTML);
  printWindow.document.write("</body></html>");
  printWindow.document.close();
  
  setTimeout(() => {
    printWindow.print();
  }, 250);
};

window.backToVerify = () => {
  const verifySection = document.getElementById("verify");
  const preview = document.getElementById("verify-certificate-preview");
  const form = document.getElementById("verify-form");
  
  if (verifySection) {
    verifySection.classList.remove("showing-certificate");
  }
  if (preview) {
    preview.innerHTML = "";
    preview.hidden = true;
  }
  if (form) {
    form.reset();
  }
  document.body.classList.remove('certificate-only');
  
  // Scroll back to the verify section
  verifySection?.scrollIntoView({ behavior: "smooth" });
};

(async function bootstrap() {
  // Optimistic render: if we have a cached snapshot from a previous
  // successful login, show it in the header immediately. This runs
  // synchronously (before the `await` below yields to the event loop), so
  // on every page navigation the profile pill appears right away instead of
  // flashing to "Login" for the second or so it takes Firebase to confirm
  // the session. The real onAuthStateChanged handler above will correct
  // this shortly after with the authoritative state (e.g. hide it again if
  // the user was actually signed out elsewhere).
  if (!currentUser) {
    const cachedUser = getLastUserSnapshot();
    if (cachedUser) {
      currentUser = cachedUser;
      updateHeaderAuthLink();
    }
  }
  // All of these are independent reads with no dependency on one another,
  // so they're fetched in parallel (one Promise.all) rather than one after
  // another — loadOverridesCache() used to be awaited separately AFTER this
  // Promise.all resolved, which added a full extra serial network round-trip
  // to every single page load for no reason.
  // Start essential background data loads in parallel but do NOT await
  // here — awaiting caused every page navigation to block until all
  // caches resolved, producing a visible delay. Individual pages can
  // still `await window.dataReadyPromise` when they need the data.
  window.dataReadyPromise = Promise.all([
    authReadyPromise,
    loadCoursesCache(),
    loadCertificatesCache(),
    loadCategoriesCache(),
    loadOverridesCache().catch((err) => console.warn('loadOverridesCache failed', err))
  ]).catch((err) => console.warn('dataReadyPromise failed', err));

  if (page === "dashboard") {
    if (!currentUser) {
      window.location.href = "login.html";
      return;
    }
    if (currentUser.role === "admin" || currentUser.role === "instructor") {
      window.location.href = getPortalHref(currentUser.role);
      return;
    }
  }

  if (page !== "home") {
    document.body.classList.remove('certificate-only');
    document.querySelectorAll('.verify-section.showing-certificate').forEach((section) => section.classList.remove('showing-certificate'));
  }

  try {
    applyContentOverrides(page);
  } catch (error) {
    console.warn("applyContentOverrides failed", error);
  }
  updateHeaderAuthLink();
  bindLoginForm();
  bindLogoutButtons();
  window.addEventListener("DOMContentLoaded", () => {
    try {
      applyContentOverrides(page);
    } catch (error) {
      console.warn("applyContentOverrides failed", error);
    }
    updateHeaderAuthLink();
    bindLoginForm();
    bindLogoutButtons();
  });
  window.addEventListener("load", updateHeaderAuthLink);
  window.addEventListener("pageshow", updateHeaderAuthLink);

  try {
    runPageLogic();
  } catch (error) {
    console.warn('runPageLogic failed', error);
  }
  // Initialize inline admin edit toggle for admins even if page logic has issues
  initAdminInlineEdit?.();
})();

/* Inline admin edit tools: allow admins to click page elements and save
   content overrides directly without using the admin page form. */
function initAdminInlineEdit() {
  // Admins can use inline Edit Mode on the auth pages only when those pages
  // are opened from the admin experience (for example via the admin sidebar).
  // Opening login/signup directly as standalone files should not expose it.
  const isAuthPage = page === "login" || page === "signup";
  const cameFromAdmin = new URLSearchParams(window.location.search).get("from") === "admin";
  const canUseEditMode = isAdmin() && (isAuthPage ? cameFromAdmin : true)
    || (isInstructor() && page === "programs");
  if (!canUseEditMode) return;

  const pageKey = page;
  let editMode = false;
  let lastHighlighted = null;
  const editHistory = [];
  let historyLocked = false;

  const toggle = document.createElement('button');
  toggle.id = 'bhf-admin-edit-toggle';
  toggle.type = 'button';
  toggle.title = 'Toggle edit mode';
  toggle.textContent = 'Edit Mode';
  document.body.appendChild(toggle);

  const undoButton = document.createElement('button');
  undoButton.id = 'bhf-admin-edit-undo';
  undoButton.type = 'button';
  undoButton.title = 'Undo last edit';
  undoButton.textContent = 'Undo';
  undoButton.disabled = true;
  document.body.appendChild(undoButton);

  let pageToggleButton = document.getElementById('bhf-admin-edit-page-button');
  const editPageContainers = ['page-title', 'admin-actions', 'page-shell'];
  if (!pageToggleButton && ['programs', 'admin', 'home', 'verify'].includes(pageKey)) {
    const container = editPageContainers
      .map((selector) => document.querySelector(`.${selector}`))
      .find(Boolean);

    if (container) {
      pageToggleButton = document.createElement('button');
      pageToggleButton.id = 'bhf-admin-edit-page-button';
      pageToggleButton.type = 'button';
      pageToggleButton.title = 'Toggle edit mode';
      pageToggleButton.textContent = 'Edit Mode';
      pageToggleButton.className = 'bhf-admin-edit-page-button';
      container.appendChild(pageToggleButton);
    }
  }

  if (pageToggleButton && pageKey === 'programs') {
    pageToggleButton.style.position = 'absolute';
    pageToggleButton.style.top = '1.75rem';
    pageToggleButton.style.right = '1.75rem';
    pageToggleButton.style.zIndex = '10';
  }

  const updateUndoState = () => {
    undoButton.disabled = editHistory.length === 0;
  };

  const updateToggleText = () => {
    const label = editMode ? 'Disable edit mode' : 'Edit Mode';
    toggle.textContent = label;
    if (pageToggleButton) pageToggleButton.textContent = label;
  };

  const fileToDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result?.toString() || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  const openImageEditor = async (currentUrl) => {
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'bhf-admin-image-editor-overlay';
      overlay.innerHTML = `
        <div class="bhf-admin-image-editor">
          <h2>Edit Image</h2>
          <p>Paste an image URL, upload a local image, or use clipboard image.</p>
          <label class="bhf-admin-image-label">Image URL
            <input type="text" id="bhf-admin-image-url" placeholder="https://..." />
          </label>
          <div class="bhf-admin-image-actions">
            <input type="file" id="bhf-admin-image-file" accept="image/*" />
            <button type="button" id="bhf-admin-image-paste">Paste clipboard image</button>
          </div>
          <div class="bhf-admin-image-error" id="bhf-admin-image-error"></div>
          <div class="bhf-admin-image-buttons">
            <button type="button" id="bhf-admin-image-cancel">Cancel</button>
            <button type="button" id="bhf-admin-image-save">Save</button>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);

      const urlInput = overlay.querySelector('#bhf-admin-image-url');
      const fileInput = overlay.querySelector('#bhf-admin-image-file');
      const pasteButton = overlay.querySelector('#bhf-admin-image-paste');
      const errorBox = overlay.querySelector('#bhf-admin-image-error');
      const saveButton = overlay.querySelector('#bhf-admin-image-save');
      const cancelButton = overlay.querySelector('#bhf-admin-image-cancel');

      urlInput.value = currentUrl || '';
      if (!navigator.clipboard || !navigator.clipboard.read) {
        pasteButton.disabled = true;
        pasteButton.textContent = 'Clipboard paste unavailable';
      }

      const cleanup = () => {
        overlay.remove();
      };

      const setError = (message) => {
        if (errorBox) errorBox.textContent = message;
      };

      const submit = async () => {
        const value = urlInput.value.trim();
        if (!value) {
          setError('Enter a valid image URL or upload/paste an image.');
          return;
        }
        cleanup();
        resolve(value);
      };

      fileInput.addEventListener('change', async (event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        try {
          const dataUrl = await fileToDataUrl(file);
          urlInput.value = dataUrl;
          setError('');
        } catch (err) {
          setError('Unable to read the selected file.');
        }
      });

      pasteButton.addEventListener('click', async () => {
        if (!navigator.clipboard || !navigator.clipboard.read) {
          setError('Clipboard image support is unavailable in this browser.');
          return;
        }

        try {
          const items = await navigator.clipboard.read();
          for (const item of items) {
            const type = item.types.find((type) => type.startsWith('image/'));
            if (type) {
              const blob = await item.getType(type);
              const dataUrl = await fileToDataUrl(blob);
              urlInput.value = dataUrl;
              setError('');
              showToast('Clipboard image loaded. Click Save to apply.', 'success');
              return;
            }
          }
          setError('No image found in clipboard. Copy an image and try again.');
        } catch (err) {
          console.error('Clipboard read failed', err);
          setError('Unable to read clipboard data. Try using image URL or upload.');
        }
      });

      cancelButton.addEventListener('click', () => {
        cleanup();
        resolve(null);
      });
      saveButton.addEventListener('click', submit);

      overlay.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submit();
        if (e.key === 'Escape') {
          cleanup();
          resolve(null);
        }
      });

      urlInput.focus();
    });
  };

  const pushEditHistory = (entry) => {
    if (historyLocked) return;
    editHistory.push(entry);
    updateUndoState();
  };

  const applyOverrideValue = (selector, type, value) => {
    document.querySelectorAll(selector).forEach((element) => {
      if (!element) return;
      if (type === 'image' && element.tagName === 'IMG') {
        element.src = value;
      } else if (type === 'text' && ADMIN_TEXT_TAGS.includes(element.tagName)) {
        element.textContent = value;
      } else if (type === 'position') {
        try {
          const pos = value ? JSON.parse(value) : { x: 0, y: 0 };
          applyOffset(element, Number(pos.x) || 0, Number(pos.y) || 0);
        } catch (err) {
          applyOffset(element, 0, 0);
        }
      } else if (type === 'size') {
        try {
          const size = value ? JSON.parse(value) : {};
          applySize(element, size.width, size.height);
        } catch (err) {
          applySize(element, null, null);
        }
      }
    });
  };

  // --- Drag-to-move support -------------------------------------------------
  // Reads any offset already applied to an element, whether it was set by a
  // previous drag in this session (dataset) or restored from a saved
  // "position" override on page load (inline transform style).
  const getStoredOffset = (el) => {
    if (el.dataset.bhfOffsetX !== undefined || el.dataset.bhfOffsetY !== undefined) {
      return {
        x: parseFloat(el.dataset.bhfOffsetX || '0') || 0,
        y: parseFloat(el.dataset.bhfOffsetY || '0') || 0
      };
    }
    const match = (el.style.transform || '').match(/translate\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px\s*\)/);
    if (match) return { x: parseFloat(match[1]) || 0, y: parseFloat(match[2]) || 0 };
    return { x: 0, y: 0 };
  };

  const applyOffset = (el, x, y) => {
    el.style.transform = (x || y) ? `translate(${x}px, ${y}px)` : '';
    el.dataset.bhfOffsetX = String(x);
    el.dataset.bhfOffsetY = String(y);
  };

  // --- Resize support --------------------------------------------------------
  const RESIZE_HANDLE_ZONE = 18; // px hot-zone around the bottom-right corner
  const MIN_SIZE = 24; // smallest an element can be resized down to

  const isInResizeHandle = (el, clientX, clientY) => {
    const rect = el.getBoundingClientRect();
    return (
      clientX >= rect.right - RESIZE_HANDLE_ZONE && clientX <= rect.right + 8 &&
      clientY >= rect.bottom - RESIZE_HANDLE_ZONE && clientY <= rect.bottom + 8
    );
  };

  const getStoredSize = (el) => {
    const rect = el.getBoundingClientRect();
    return {
      width: parseFloat(el.style.width) || rect.width,
      height: parseFloat(el.style.height) || rect.height
    };
  };

  const applySize = (el, width, height) => {
    if (width) {
      el.style.width = `${Math.round(width)}px`;
      el.dataset.bhfWidth = String(Math.round(width));
    } else {
      el.style.width = '';
      delete el.dataset.bhfWidth;
    }
    if (height) {
      el.style.height = `${Math.round(height)}px`;
      el.dataset.bhfHeight = String(Math.round(height));
    } else {
      el.style.height = '';
      delete el.dataset.bhfHeight;
    }
    if (el.tagName === 'IMG' && (width || height)) el.style.objectFit = 'cover';
  };

  const DRAG_THRESHOLD = 4;
  let dragState = null;
  let suppressNextClick = false;

  const onMouseDown = (e) => {
    if (e.button !== 0) return; // left click only
    const ignoreControl = e.target.closest('#bhf-admin-edit-toggle, #bhf-admin-edit-undo, #bhf-admin-edit-page-button');
    if (ignoreControl) return;
    const el = e.target;
    if (!isSafeAdminElement(el)) return;
    const selector = getDomPathSelector(el);
    if (!selector) return;

    if (isInResizeHandle(el, e.clientX, e.clientY)) {
      const baseSize = getStoredSize(el);
      dragState = { el, selector, mode: 'resize', startX: e.clientX, startY: e.clientY, baseWidth: baseSize.width, baseHeight: baseSize.height, moved: false };
      return;
    }

    const base = getStoredOffset(el);
    dragState = { el, selector, mode: 'move', startX: e.clientX, startY: e.clientY, baseX: base.x, baseY: base.y, moved: false };
  };

  const onMouseMove = (e) => {
    if (!dragState) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;

    if (dragState.mode === 'resize') {
      if (!dragState.moved) {
        dragState.moved = true;
        dragState.el.classList.add('bhf-admin-edit-resizing');
      }
      const newWidth = Math.max(MIN_SIZE, Math.round(dragState.baseWidth + dx));
      const newHeight = Math.max(MIN_SIZE, Math.round(dragState.baseHeight + dy));
      applySize(dragState.el, newWidth, newHeight);
      return;
    }

    if (!dragState.moved) {
      dragState.moved = true;
      dragState.el.classList.add('bhf-admin-edit-dragging');
    }
    applyOffset(dragState.el, Math.round(dragState.baseX + dx), Math.round(dragState.baseY + dy));
  };

  const onMouseUp = () => {
    if (!dragState) return;
    const { el, selector, mode, moved } = dragState;

    if (mode === 'resize') {
      el.classList.remove('bhf-admin-edit-resizing');
      const { baseWidth, baseHeight } = dragState;
      dragState = null;
      if (!moved) return;
      suppressNextClick = true;
      const finalSize = getStoredSize(el);
      const previousValue = JSON.stringify({ width: baseWidth, height: baseHeight });
      const newValue = JSON.stringify(finalSize);
      saveContentOverride(pageKey, selector, newValue, 'size');
      pushEditHistory({ pageKey, selector, type: 'size', previousValue, newValue });
      showToast('Size updated and saved.', 'success');
      return;
    }

    const { baseX, baseY } = dragState;
    el.classList.remove('bhf-admin-edit-dragging');
    dragState = null;
    if (!moved) return; // treat as a normal click; let onClick open the editor

    suppressNextClick = true;
    const finalOffset = getStoredOffset(el);
    const previousValue = JSON.stringify({ x: baseX, y: baseY });
    const newValue = JSON.stringify(finalOffset);
    saveContentOverride(pageKey, selector, newValue, 'position');
    pushEditHistory({ pageKey, selector, type: 'position', previousValue, newValue });
    showToast('Position updated and saved.', 'success');
  };

  const undoLastEdit = async () => {
    if (!editHistory.length) {
      showToast('Nothing to undo.', 'info');
      return;
    }

    const lastEdit = editHistory.pop();
    updateUndoState();
    historyLocked = true;

    try {
      applyOverrideValue(lastEdit.selector, lastEdit.type, lastEdit.previousValue || '');
      if (lastEdit.previousValue == null) {
        clearContentOverride(lastEdit.pageKey, lastEdit.selector, { skipRemote: false });
      } else {
        saveContentOverride(lastEdit.pageKey, lastEdit.selector, lastEdit.previousValue, lastEdit.type, { skipHistory: true });
      }
      showToast('Undo complete: previous value restored.', 'success');
    } catch (error) {
      console.error('Undo failed', error);
      showToast('Undo failed. Please try again.', 'error');
    }

    historyLocked = false;
  };

  const getDomPathSelector = (el) => {
    if (!el || el.nodeType !== 1) return null;
    if (el.id) return `#${el.id}`;
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node.tagName.toLowerCase() !== 'html') {
      const tag = node.tagName.toLowerCase();
      const parent = node.parentNode;
      if (!parent) break;
      // Dynamically-rendered list items (e.g. Program Category cards) can
      // change order/count between renders, which breaks a plain
      // nth-of-type index. If this node or its own container carries a
      // stable identifying attribute, anchor the selector to that instead
      // of its position so saved edits keep targeting the right element.
      const stableAttr = node.getAttribute && (node.getAttribute('data-category') ? 'data-category' : null);
      if (stableAttr) {
        parts.unshift(`${tag}[${stableAttr}="${node.getAttribute(stableAttr).replace(/"/g, '\\"')}"]`);
      } else {
        const siblings = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
        if (siblings.length > 1) {
          const ix = siblings.indexOf(node) + 1;
          parts.unshift(`${tag}:nth-of-type(${ix})`);
        } else {
          parts.unshift(tag);
        }
      }
      node = parent;
    }
    return parts.join(' > ');
  };

  const onMouseOver = (e) => {
    const el = e.target;
    if (lastHighlighted && lastHighlighted !== el) lastHighlighted.classList?.remove('bhf-admin-edit-highlight');
    if (isSafeAdminElement(el)) {
      el.classList?.add('bhf-admin-edit-highlight');
      lastHighlighted = el;
    }
  };

  const onClick = async (e) => {
    const overlay = e.target.closest('.bhf-admin-image-editor-overlay');
    if (overlay) return;
    const ignoreControl = e.target.closest('#bhf-admin-edit-toggle, #bhf-admin-edit-undo, #bhf-admin-edit-page-button');
    if (ignoreControl) return;
    if (suppressNextClick) {
      suppressNextClick = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    const el = e.target;
    if (!isSafeAdminElement(el)) {
      showToast('This element cannot be edited.', 'error');
      return;
    }

    const selector = getDomPathSelector(el);
    if (!selector) {
      showToast('Unable to determine selector for this element.', 'error');
      return;
    }

    // Only admins can push a change site-wide. Instructors (who only reach
    // this code on the Browse Programs page) always save scoped to that
    // page, so they can't accidentally overwrite shared content elsewhere.
    const targetPage = isAdmin() && window.confirm('Apply this change to all pages? OK = Yes, Cancel = This page only') ? 'global' : pageKey;
    const previousValue = el.tagName === 'IMG' ? el.src : el.textContent;

    if (el.tagName === 'IMG') {
      const url = await openImageEditor(el.src || '');
      if (!url) return;
      if (!isValidImageUrl(url)) {
        showToast('Invalid image URL.', 'error');
        return;
      }
      el.src = url;
      pushEditHistory({ pageKey: targetPage, selector, type: 'image', previousValue, newValue: url });
      showToast('Saving image…', 'success');
      const result = await saveContentOverride(targetPage, selector, url, 'image');
      showToast(
        result.synced
          ? 'Image updated and saved.'
          : result.reason === 'not-signed-in'
            ? 'Image updated on this browser only — sign in as admin to save it for everyone.'
            : "Image updated here, but saving to the server failed. It won't survive a reload or show on other devices.",
        result.synced ? 'success' : 'error'
      );
    } else {
      const text = window.prompt('Enter new text content:', el.textContent || '');
      if (text === null) return;
      el.textContent = text;
      pushEditHistory({ pageKey: targetPage, selector, type: 'text', previousValue, newValue: text });
      showToast('Saving…', 'success');
      const result = await saveContentOverride(targetPage, selector, text, 'text');
      showToast(
        result.synced
          ? 'Text updated and saved.'
          : result.reason === 'not-signed-in'
            ? 'Text updated on this browser only — sign in as admin to save it for everyone.'
            : "Text updated here, but saving to the server failed. It won't survive a reload or show on other devices.",
        result.synced ? 'success' : 'error'
      );
    }
  };

  const enableEditMode = () => {
    if (editMode) return;
    editMode = true;
    toggle.classList.add('active');
    updateToggleText();
    document.addEventListener('mouseover', onMouseOver, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('mouseup', onMouseUp, true);
    showToast('Edit mode enabled. Click text/images to edit, drag to move, or drag the corner handle to resize.', 'info');
  };

  const disableEditMode = () => {
    if (!editMode) return;
    editMode = false;
    toggle.classList.remove('active');
    updateToggleText();
    document.removeEventListener('mouseover', onMouseOver, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('mousedown', onMouseDown, true);
    document.removeEventListener('mousemove', onMouseMove, true);
    document.removeEventListener('mouseup', onMouseUp, true);
    if (dragState?.el) {
      dragState.el.classList.remove('bhf-admin-edit-dragging');
      dragState.el.classList.remove('bhf-admin-edit-resizing');
    }
    dragState = null;
    suppressNextClick = false;
    if (lastHighlighted) lastHighlighted.classList.remove('bhf-admin-edit-highlight');
    lastHighlighted = null;
    showToast('Edit mode disabled.', 'info');
  };

  toggle.addEventListener('click', () => {
    if (!editMode) enableEditMode(); else disableEditMode();
  });

  if (pageToggleButton) {
    pageToggleButton.addEventListener('click', () => {
      if (!editMode) enableEditMode(); else disableEditMode();
    });
  }

  undoButton.addEventListener('click', undoLastEdit);

  document.addEventListener('keydown', (e) => {
    if (editMode && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      undoLastEdit();
      return;
    }
    if (e.key === 'Escape' && editMode) disableEditMode();
  });
}

function runPageLogic() {

if (page === "home") {
  const auth = getAuth();
  const heroTitle = document.querySelector('.hero-copy h1');
  const welcomeCard = document.querySelector('.hero-copy .hero-welcome');
  /* FIX: was selecting by href="login.html", which updateHeaderAuthLink() had
     already changed by the time this ran. Now selects by a stable id instead. */
  const portalButton = document.getElementById('hero-portal-btn');

  if (auth) {
    const targetPage = getPortalHref(auth.role);
    if (heroTitle) {
      heroTitle.textContent = `Welcome back, ${auth.name.split(' ')[0]} — advance your career with trusted BHF learning programs.`;
    }
    if (welcomeCard) {
      welcomeCard.textContent = `You are signed in. Explore courses, manage your certifications, and review exam schedules.`;
      welcomeCard.style.display = "block";
    }
    if (portalButton) {
      portalButton.href = targetPage;
      portalButton.textContent = auth.role === "admin" ? "Admin Panel" : auth.role === "instructor" ? "Instructor Panel" : "My Dashboard";
    }
  }

  const form = document.getElementById("verify-form");
  const result = document.getElementById("verify-result");
  const preview = document.getElementById("verify-certificate-preview");

  const renderVerifyMessage = (message, ok) => {
    if (preview) {
      preview.innerHTML = "";
      preview.hidden = true;
    }
    result.innerHTML = message;
    result.style.color = ok === null ? "" : (ok ? "#114b88" : "#b33a3a");
    
    // Remove the showing-certificate class when displaying messages
    const verifySection = document.getElementById("verify");
    if (verifySection) {
      verifySection.classList.remove("showing-certificate");
    }
  };

  // Renders a verified certificate preview using an inline certificate card design.
  const renderVerifiedCertificate = async (record) => {
    if (!preview) return;
    const safeName = (record.name || 'Recipient Name').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safeCourse = (record.course || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let safeDateText = record.date || '';
    if (!safeDateText && record.issuedAt) {
      const issued = new Date(record.issuedAt);
      if (!isNaN(issued.getTime())) {
        safeDateText = issued.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
      }
    }
    const safeDate = safeDateText.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safeCode = (record.code || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let expiryLabel = record.expiryDate;
    if (!expiryLabel) {
      const issued = record.issuedAt ? new Date(record.issuedAt) : new Date(record.date);
      if (!isNaN(issued.getTime())) {
        const fallbackExpiry = new Date(issued);
        fallbackExpiry.setDate(fallbackExpiry.getDate() + 365);
        expiryLabel = fallbackExpiry.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
      }
    }
    const safeExpiry = (expiryLabel || 'Not set').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    preview.hidden = false;
    preview.innerHTML = `
      <div class="verified-certificate-wrapper">
        <div class="verified-certificate-card" id="verified-certificate-card">
          <div class="certificate-inner">
            <div class="certificate-header">
              <div class="certificate-logo-rounded">
                <span class="certificate-logo-text">BHF</span>
              </div>
              <div class="certificate-brand-text">
                <div class="certificate-brand-title">BHF Certification Academy</div>
                <div class="certificate-brand-subtitle">Training &amp; Certification</div>
              </div>
            </div>

            <div class="certificate-title-block">
              <h1 class="certificate-main-title">BHF Certifications</h1>
              <p class="certificate-subtitle">Certificate of Completion</p>
            </div>

            <div class="certificate-body">
              <h2 class="certificate-recipient">${safeName}</h2>
              <p class="certificate-note">Has successfully completed the certification requirements and is authorized as a verified participant for the following program</p>
              <div class="certificate-program-row">
                <div class="certificate-program-text">
                  <strong>${safeCourse}</strong>
                  <p class="certificate-program-meta">Verified certification issued by BHF Certification Academy</p>
                </div>
                <svg class="certificate-badge-icon" viewBox="0 0 200 190" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                  <g stroke="var(--cert-accent)" stroke-width="2.4" stroke-linecap="round" fill="none">
                    <path d="M70 150 C40 150 20 130 18 100" />
                    <path d="M30 108 L18 100 L28 92" />
                    <path d="M35 122 L22 116 L30 106" />
                    <path d="M42 135 L28 132 L34 120" />
                    <path d="M52 145 L38 145 L42 132" />
                    <path d="M62 150 L48 152 L50 138" />
                  </g>
                  <g stroke="var(--cert-accent)" stroke-width="2.4" stroke-linecap="round" fill="none">
                    <path d="M130 150 C160 150 180 130 182 100" />
                    <path d="M170 108 L182 100 L172 92" />
                    <path d="M165 122 L178 116 L170 106" />
                    <path d="M158 135 L172 132 L166 120" />
                    <path d="M148 145 L162 145 L158 132" />
                    <path d="M138 150 L152 152 L150 138" />
                  </g>
                  <circle cx="100" cy="80" r="46" fill="var(--accent-dark)" />
                  <circle cx="100" cy="80" r="38" fill="#ffffff" stroke="var(--cert-accent)" stroke-width="2" />
                  <path d="M82 80 L94 92 L120 64" stroke="var(--cert-accent)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none" />
                  <g fill="var(--cert-accent)">
                    <path d="M86 158 l2.4 5 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z" />
                    <path d="M100 162 l2.6 5.4 6 .9-4.3 4.2 1 6-5.3-2.8-5.3 2.8 1-6-4.3-4.2 6-.9z" />
                    <path d="M114 158 l2.4 5 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z" />
                  </g>
                </svg>
              </div>
              <p class="certificate-valid-through">Valid Through <strong>${safeExpiry}</strong></p>
            </div>

            <div class="certificate-footer">
              <div class="certificate-footer-col certificate-footer-left">
                <p class="certificate-detail-label">Validate this certificate's authenticity at</p>
                <p class="certificate-verify-link">bhf-training-and-certificate.web.app</p>
                <p class="certificate-detail-label" style="margin-top:0.6rem;">Certificate ID <span class="certificate-id-value">${safeCode}</span></p>
                <p class="certificate-detail-label" style="margin-top:0.6rem;">Date Issued <span class="certificate-id-value">${safeDate}</span></p>
              </div>
              <div class="certificate-footer-col certificate-footer-right">
                <svg class="certificate-signature-svg" viewBox="0 0 180 50" xmlns="http://www.w3.org/2000/svg">
                  <path d="M8,35 C16,10 24,42 32,18 C40,-4 46,40 54,22 C62,6 70,32 78,16 C86,2 92,34 100,20 C108,8 114,30 122,18 C128,10 134,24 140,16 C146,10 152,20 158,14" fill="none" stroke="#1a1a1a" stroke-width="2.2" stroke-linecap="round" />
                </svg>
                <p class="certificate-detail certificate-signatory">Charles Wang</p>
                <p class="certificate-detail-label">Program Director</p>
              </div>
            </div>
          </div>
          <div class="certificate-ribbon"></div>
        </div>

        <aside class="certificate-modal-right">
          <div class="verified-certificate-info">
            <div class="certificate-verified-badge">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>
              <span>Certificate Verified</span>
            </div>
            <div class="certificate-detail-list">
              <div class="certificate-detail-item">
                <span class="detail-label">Date Issued</span>
                <span class="detail-value">${safeDate}</span>
              </div>
              <div class="certificate-detail-item certificate-detail-item--id">
                <span class="detail-label">Certificate ID</span>
                <span class="detail-value detail-value--code">${safeCode}</span>
              </div>
              <div class="certificate-detail-item">
                <span class="detail-label">Expiry Date</span>
                <span class="detail-value">${safeExpiry}</span>
              </div>
            </div>

            <div class="verified-certificate-actions certificate-modal-button-row">
              <button class="btn btn-secondary certificate-btn-back" onclick="backToVerify()">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"></path><path d="m12 19-7-7 7-7"></path></svg>
                Back to Verify
              </button>
              <button class="btn btn-secondary certificate-btn-print" onclick="printCertificate('verified-certificate-card')">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7"></path><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><path d="M6 14h12v8H6z"></path></svg>
                Print Certificate
              </button>
              <button class="btn btn-primary certificate-btn-download" onclick="downloadCertificate('verified-certificate-card', '${safeName.replace(/'/g, "\\'")}')">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><path d="M7 10l5 5 5-5"></path><path d="M12 15V3"></path></svg>
                Download Certificate
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    try {
      applyContentOverrides('home');
    } catch (error) {
      console.warn('Failed to apply admin overrides to verify preview', error);
    }

    const verifySection = document.getElementById("verify");
    if (verifySection) {
      verifySection.classList.add("showing-certificate");
      document.body.classList.add('certificate-only');
      setTimeout(() => {
        verifySection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        window.scrollBy(0, -90);
      }, 100);
    }
  };



  // Opens the same certificate modal used on the dashboard's "My
  // Certificates" page, populated with the verified record's details.
  const openVerifiedCertificateModal = async (record) => {
    const modal = document.getElementById("certificate-modal");
    const modalContent = document.getElementById("certificate-modal-content");
    if (!modal || !modalContent) return;

    const safeName = escapeHtml(record.name || "Recipient Name");
    const safeCourse = escapeHtml(record.course || 'the program');
    const safeDate = escapeHtml(record.date || "—");
    const safeCode = escapeHtml(record.code || "");

    let expiryLabel = record.expiryDate;
    if (!expiryLabel) {
      const issued = record.issuedAt ? new Date(record.issuedAt) : new Date(record.date);
      if (!isNaN(issued.getTime())) {
        const fallbackExpiry = new Date(issued);
        fallbackExpiry.setDate(fallbackExpiry.getDate() + 365);
        expiryLabel = fallbackExpiry.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
      }
    }
    const safeExpiry = escapeHtml(expiryLabel || "Not set");

    modalContent.innerHTML = `
      <div id="verify-certificate-card" class="verified-certificate-wrapper certificate-modal-expanded">
        <div class="certificate-modal-columns">
          <div class="certificate-modal-left">
            <div id="verify-certificate-image" class="verified-certificate-card">
              <div class="certificate-inner">
                <div class="certificate-header">
                  <div class="certificate-logo-rounded">
                    <span class="certificate-logo-text">BHF</span>
                  </div>
                  <div class="certificate-brand-text">
                    <div class="certificate-brand-title">BHF Certification Academy</div>
                    <div class="certificate-brand-subtitle">Training &amp; Certification</div>
                  </div>
                </div>

                <div class="certificate-title-block">
                  <h1 class="certificate-main-title">BHF Certifications</h1>
                  <p class="certificate-subtitle">Certificate of Completion</p>
                </div>

                <div class="certificate-body">
                  <h2 class="certificate-recipient">${safeName}</h2>
                  <p class="certificate-note">Has successfully completed the certification requirements and is authorized as a verified participant for the following program</p>
                  <div class="certificate-program-row">
                    <div class="certificate-program-text">
                      <strong>${safeCourse}</strong>
                      <p class="certificate-program-meta">Verified certification issued by BHF Certification Academy</p>
                    </div>
                    <svg class="certificate-badge-icon" viewBox="0 0 200 190" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                      <g stroke="var(--cert-accent)" stroke-width="2.4" stroke-linecap="round" fill="none">
                        <path d="M70 150 C40 150 20 130 18 100" />
                        <path d="M30 108 L18 100 L28 92" />
                        <path d="M35 122 L22 116 L30 106" />
                        <path d="M42 135 L28 132 L34 120" />
                        <path d="M52 145 L38 145 L42 132" />
                        <path d="M62 150 L48 152 L50 138" />
                      </g>
                      <g stroke="var(--cert-accent)" stroke-width="2.4" stroke-linecap="round" fill="none">
                        <path d="M130 150 C160 150 180 130 182 100" />
                        <path d="M170 108 L182 100 L172 92" />
                        <path d="M165 122 L178 116 L170 106" />
                        <path d="M158 135 L172 132 L166 120" />
                        <path d="M148 145 L162 145 L158 132" />
                        <path d="M138 150 L152 152 L150 138" />
                      </g>
                      <circle cx="100" cy="80" r="46" fill="var(--accent-dark)" />
                      <circle cx="100" cy="80" r="38" fill="#ffffff" stroke="var(--cert-accent)" stroke-width="2" />
                      <path d="M82 80 L94 92 L120 64" stroke="var(--cert-accent)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none" />
                      <g fill="var(--cert-accent)">
                        <path d="M86 158 l2.4 5 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z" />
                        <path d="M100 162 l2.6 5.4 6 .9-4.3 4.2 1 6-5.3-2.8-5.3 2.8 1-6-4.3-4.2 6-.9z" />
                        <path d="M114 158 l2.4 5 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z" />
                      </g>
                    </svg>
                  </div>
                  <p class="certificate-valid-through">Valid Through <strong>${safeExpiry}</strong></p>
                </div>

                <div class="certificate-footer">
                  <div class="certificate-footer-col certificate-footer-left">
                    <p class="certificate-detail-label">Validate this certificate's authenticity at</p>
                    <p class="certificate-verify-link">bhf-training-and-certificate.web.app</p>
                    <p class="certificate-detail-label" style="margin-top:0.6rem;">Certificate ID <span class="certificate-id-value">${safeCode}</span></p>
                    <p class="certificate-detail-label" style="margin-top:0.6rem;">Date Issued <span class="certificate-id-value">${safeDate}</span></p>
                  </div>
                  <div class="certificate-footer-col certificate-footer-right">
                    <svg class="certificate-signature-svg" viewBox="0 0 180 50" xmlns="http://www.w3.org/2000/svg">
                      <path d="M8,35 C16,10 24,42 32,18 C40,-4 46,40 54,22 C62,6 70,32 78,16 C86,2 92,34 100,20 C108,8 114,30 122,18 C128,10 134,24 140,16 C146,10 152,20 158,14" fill="none" stroke="#1a1a1a" stroke-width="2.2" stroke-linecap="round" />
                    </svg>
                    <p class="certificate-detail certificate-signatory">Charles Wang</p>
                    <p class="certificate-detail-label">Program Director</p>
                  </div>
                </div>
              </div>
              <div class="certificate-ribbon"></div>
            </div>
          </div>
          <aside class="certificate-modal-right">
            <div class="verified-certificate-info">
              <div class="certificate-status-row">
                <div class="certificate-status-icon">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>
                </div>
                <div class="certificate-status-text">
                  <p class="certificate-status-title">Certificate Verified</p>
                  <p class="certificate-status-sub">This certificate is valid and verified.</p>
                </div>
              </div>

              <div class="certificate-detail-list">
                <div class="certificate-detail-item">
                  <div class="certificate-detail-icon">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                  </div>
                  <div class="certificate-detail-text">
                    <span class="detail-label">Date Issued</span>
                    <span class="detail-value">${safeDate}</span>
                  </div>
                </div>
                <div class="certificate-detail-item certificate-detail-item--id">
                  <div class="certificate-detail-icon">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"></rect><line x1="6" y1="15" x2="10" y2="15"></line><line x1="14" y1="15" x2="18" y2="15"></line><circle cx="8" cy="10" r="1.5"></circle></svg>
                  </div>
                  <div class="certificate-detail-text certificate-detail-text--id">
                    <span class="detail-label">Certificate ID</span>
                    <div class="certificate-id-box">
                      <span class="detail-value detail-value--code" id="verify-modal-code-text">${safeCode}</span>
                      <button type="button" class="certificate-id-copy" id="verify-modal-copy" aria-label="Copy certificate ID">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                      </button>
                    </div>
                  </div>
                </div>
                <div class="certificate-detail-item">
                  <div class="certificate-detail-icon">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                  </div>
                  <div class="certificate-detail-text">
                    <span class="detail-label">Expiry Date</span>
                    <span class="detail-value">${safeExpiry}</span>
                  </div>
                </div>
              </div>

              <div class="verified-certificate-actions certificate-modal-button-row">
                <button class="btn btn-secondary certificate-btn-back" onclick="backToVerify()">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"></path><path d="m12 19-7-7 7-7"></path></svg>
                  Back to Verify
                </button>
                <button class="btn btn-secondary certificate-btn-print" onclick="printCertificate('verify-certificate-card')">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7"></path><path d="M6 18H4a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><path d="M6 14h12v8H6z"></path></svg>
                  Print Certificate
                </button>
                <button class="btn btn-primary certificate-btn-download" id="verify-modal-download">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><path d="M7 10l5 5 5-5"></path><path d="M12 15V3"></path></svg>
                  Download Certificate
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    `;

    modal.classList.remove("hidden");

    const closeBtn = document.getElementById("certificate-modal-close");
    const modalDownload = document.getElementById("verify-modal-download");
    const modalCopy = document.getElementById("verify-modal-copy");
    const closeModal = () => modal.classList.add("hidden");

    // Use onclick (not addEventListener) for the static close button/overlay
    // so re-opening the modal never stacks duplicate handlers.
    closeBtn.onclick = closeModal;
    modal.onclick = (ev) => { if (ev.target === modal) closeModal(); };
    modalDownload.onclick = () => downloadCertificate("verify-certificate-card", safeName.replace(/\s+/g, "-"));
    modalCopy.onclick = () => {
      const codeText = document.getElementById("verify-modal-code-text")?.textContent || "";
      if (navigator.clipboard && codeText) {
        navigator.clipboard.writeText(codeText).then(() => {
          modalCopy.classList.add("is-copied");
          setTimeout(() => modalCopy.classList.remove("is-copied"), 1500);
        }).catch(() => {});
      }
    };
  };

  if (form && result) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();

      const rawInput = document.getElementById("certificate-code").value;
      const code = normalizeCertificateCode(rawInput);
      
      // Extract the certificate code part — handle cases where users copy "Certificate ID BHFXXX..." or similar
      // First try to match at the end of the string (cleaner paste)
      let codeMatch = code.match(/BHF[A-Z0-9]{13}$/);
      // If not found at end, search anywhere in the string (handles extra text before/after)
      if (!codeMatch) {
        codeMatch = code.match(/BHF[A-Z0-9]{13}/);
      }
      const finalCode = codeMatch ? codeMatch[0] : code;

      if (finalCode.length !== 16 || !finalCode.match(/^BHF[A-Z0-9]{13}$/)) {
        renderVerifyMessage("Please enter a valid certificate code. It should be a 16-character code starting with BHF (example: BHFABCD1234XYZWV).", false);
        return;
      }

      const submitButton = form.querySelector('button[type="submit"]');
      if (submitButton) submitButton.disabled = true;
      renderVerifyMessage("Checking\u2026", null);

      try {
        // Always look this up live against Firestore (not the local cache),
        // so a certificate issued on any device, moments ago, verifies
        // correctly here — this is the whole point of "verify from another device".
        const record = await fetchCertificateByCode(finalCode);
        if (!record) {
          renderVerifyMessage("No matching certificate was found. Please contact the academy office.", false);
          return;
        }
        renderVerifyMessage("Certificate verified. Generating preview…", true);
        result.style.color = "";

        try {
          await renderVerifiedCertificate(record);
        } catch (renderError) {
          console.error("Failed to render verified certificate preview", renderError);
          await openVerifiedCertificateModal(record);
        }
      } catch (error) {
        console.error("Certificate verification failed", error);
        renderVerifyMessage("Something went wrong while verifying. Please try again.", false);
      } finally {
        if (submitButton) submitButton.disabled = false;
      }
    });
  }

  /* NEW: reveal-on-scroll for any element with the .reveal class */
  const revealTargets = document.querySelectorAll(".reveal");
  if (revealTargets.length) {
    if ("IntersectionObserver" in window) {
      const revealObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-visible");
              revealObserver.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.15 }
      );
      revealTargets.forEach((target) => revealObserver.observe(target));
    } else {
      // Fallback for browsers without IntersectionObserver support
      revealTargets.forEach((target) => target.classList.add("is-visible"));
    }
  }

  /* NEW: animated count-up for hero stats with a data-count attribute */
  const countTargets = document.querySelectorAll("[data-count]");
  const animateCount = (element) => {
    const target = Number(element.dataset.count) || 0;
    const suffix = element.dataset.suffix || "";
    const duration = 1200;
    const startTime = performance.now();

    const step = (now) => {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(target * eased);
      element.textContent = `${current}${suffix}`;
      if (progress < 1) {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  };

  if (countTargets.length) {
    if ("IntersectionObserver" in window) {
      const countObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              animateCount(entry.target);
              countObserver.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.5 }
      );
      countTargets.forEach((target) => countObserver.observe(target));
    } else {
      countTargets.forEach((target) => animateCount(target));
    }
  }

  /* Program Categories preview on the homepage. This used to be six
     hand-written cards with no connection to the "categories" collection
     at all, so newly-added categories (from the Admin panel or the
     Instructor Portal) never showed up here no matter how many times they
     were published. Now it's built the same way programs.html builds its
     department cards: from BHF_COURSES defaults + getSavedCategories(). */
  const homeProgramsGrid = document.getElementById('home-programs-grid');
  const homeCategoryImages = {
    "Hospitality Management": "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=600&q=80",
    "Accounting & Finance": "https://images.unsplash.com/photo-1521737604893-d14cc237f11d?auto=format&fit=crop&w=600&q=80",
    "Information Technology": "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=600&q=80",
    "Business & Management": "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=600&q=80",
    "Professional Skills": "https://images.unsplash.com/photo-1517048676732-d65bc937f952?auto=format&fit=crop&w=600&q=80"
  };
  const renderHomePrograms = () => {
    if (!homeProgramsGrid) return;
    const defaultCats = Array.from(new Set((typeof BHF_COURSES !== 'undefined' ? BHF_COURSES : []).map((c) => c.category).filter(Boolean)));
    const savedCats = (typeof getSavedCategories === 'function' ? getSavedCategories() : []).map((c) => c.name).filter(Boolean);
    const catalog = typeof getCourseCatalog === 'function' ? getCourseCatalog() : [];
    const categories = Array.from(new Set([...defaultCats, ...savedCats]))
      .filter((category) => {
        const normalizedCategory = (category || '').trim().toLowerCase();
        if (!normalizedCategory) return false;
        return catalog.some((course) => ((course.category || 'General') || '').trim().toLowerCase() === normalizedCategory);
      });

    if (!categories.length) {
      homeProgramsGrid.innerHTML = '<p class="form-note">Programs coming soon.</p>';
      return;
    }

    homeProgramsGrid.innerHTML = categories.map((category) => {
      const matchingCourses = catalog.filter((course) => (course.category || 'General') === category);
      const img = homeCategoryImages[category]
        || matchingCourses.find((c) => c.img)?.img
        || 'https://images.unsplash.com/photo-1552664730-d307ca884978?auto=format&fit=crop&w=600&q=80';
      const desc = matchingCourses.length
        ? `${matchingCourses.length} certification course${matchingCourses.length === 1 ? '' : 's'} available.`
        : 'New program category — courses coming soon.';
      return `
        <article class="program-card reveal is-visible" data-category="${category.replace(/"/g, '&quot;')}">
          <img class="program-card-img" src="${img}" alt="${category} training" loading="lazy" />
          <h3>${category}</h3>
          <p>${desc}</p>
          <a href="programs.html">Learn More</a>
        </article>
      `;
    }).join('');
    reapplyHomeOverrides();
  };
  const reapplyHomeOverrides = () => {
    try {
      if (typeof applyContentOverrides === "function") applyContentOverrides("home");
    } catch (error) {
      console.warn("Failed to re-apply overrides after rendering home programs", error);
    }
  };

  // Categories/courses load asynchronously (see the bootstrap() IIFE
  // above), and this "home" block runs before that finishes, so render
  // once immediately with whatever's cached, then again once the real
  // data is in so newly-added categories actually appear without a
  // second page reload. renderHomePrograms() itself re-applies saved
  // overrides after each render (see reapplyHomeOverrides above) so
  // admin edits to these cards survive both the async data reload and
  // a full page reload.
  renderHomePrograms();
  if (window.dataReadyPromise) {
    window.dataReadyPromise.then(renderHomePrograms);
  }
}

if (page === "signup") {
  if (isAuthenticated()) {
    // Admins are kept on the signup page (instead of being redirected)
    // so they can use the same "Edit Mode" / "Undo" inline editing
    // tools that appear on the other public pages.
    if (!isAdmin()) {
      window.location.href = getPostAuthHref(getAuth()?.role);
    }
  }
  bindSignupForm();
}

if (page === "programs") {
  const catalogBase = typeof BHF_COURSES !== "undefined" && Array.isArray(BHF_COURSES)
    ? BHF_COURSES
    : [];

  const defaultCourses = catalogBase.length
    ? catalogBase.map((course) => ({
        title: course.title,
        description: course.description || course.desc || "Professional certification course for continued learning.",
        level: course.level || "Intermediate",
        duration: course.duration || "4 Weeks",
        category: course.category || "General",
        img: course.img || course.image
      }))
    : [];

  const categoryImages = {
    "Hospitality Management": "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=900&q=80",
    "Information Technology": "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80",
    "Business & Management": "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=900&q=80",
    "Professional Skills": "https://images.unsplash.com/photo-1517048676732-d65bc937f952?auto=format&fit=crop&w=900&q=80"
  };

  const ensureFreeStarterCourses = (courses) => {
    const blockedCategories = new Set(["fasdfsadf", "engineer"]);
    const categories = Array.from(new Set(
      [
        ...(BHF_COURSES || []).map((course) => course.category).filter(Boolean),
        ...getSavedCategories().map((category) => category.name).filter(Boolean)
      ]
    )).filter((category) => {
      const normalized = (category || '').trim().toLowerCase();
      return normalized && !blockedCategories.has(normalized);
    });

    const starters = categories.map((category) => {
      const title = `${category} Foundations (Free)`;
      const existing = courses.find((course) => normalizeCourseTitle(course.title) === normalizeCourseTitle(title));
      if (existing) return null;
      return {
        title,
        description: `A free beginner starter program for ${category.toLowerCase()} learners to explore core concepts before moving into deeper training.`,
        level: "Beginner",
        duration: "2 Weeks",
        category,
        img: categoryImages[category] || 'https://images.unsplash.com/photo-1552664730-d307ca884978?auto=format&fit=crop&w=600&q=80',
        accessRule: "free"
      };
    }).filter(Boolean);

    return [...courses, ...starters];
  };

  const getProgramCatalog = () => mergeCoursesWithSaved(ensureFreeStarterCourses(defaultCourses));

  const grid = document.getElementById("courses-grid");
  const departmentsGrid = document.getElementById("departments");
  const search = document.getElementById("course-search");
  const filter = document.getElementById("course-filter");
  const countLabel = document.querySelector(".course-count");
  let activeCategory = null;

  // Handle pay-enroll button clicks in course grid
  if (grid) {
    grid.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-course-action="pay-enroll"]');
      if (!button) return;
      const name = button.getAttribute('data-course-title');
      const category = button.getAttribute('data-course-category');
      if (!name || !category) return;
      
      // Check if course is free
      const course = getProgramCatalog().find((c) => c.title === name);
      const isFree = course && (
        course.accessRule === 'free' || course.accessRule === 'paid'
          ? course.accessRule === 'free'
          : (course.level && course.level.toLowerCase() === 'beginner')
      );
      
      if (isFree) {
        // Free course: check auth and enroll
        const auth = getAuth();
        if (!auth || !auth.email) {
          window.location.href = 'login.html';
          return;
        }
        // Free course: enroll directly
        if (typeof window.enrollCourse === 'function') {
          window.enrollCourse(name, category);
        } else {
          // Fallback: save enrollment to localStorage
          const enrollments = getEnrollments ? getEnrollments() : {};
          const email = auth.email.toLowerCase();
          const current = Array.isArray(enrollments[email]) ? enrollments[email] : [];
          if (!current.includes(name)) {
            current.push(name);
            enrollments[email] = current;
            localStorage.setItem(ENROLLMENT_STORE_KEY, JSON.stringify(enrollments));
          }
          // Await this so the redirect below can't cut the write off
          // before the enrollment doc is saved (that doc is what the
          // Admin Dashboard's Recent Enrollments panel reads from).
          await recordEnrollment({ email: auth.email, name: auth.name, course: name, category }).catch(() => {});
          window.location.href = `course-detail.html?course=${encodeURIComponent(name)}&category=${encodeURIComponent(category)}`;
        }
      } else {
        // Paid course: open payment modal (no auth check here, only on confirm)
        if (typeof window.openPaymentModal === 'function') {
          window.openPaymentModal(name, category);
        }
      }
    });
  }

  // Global handlers for onclick attributes
  window.handlePayClick = (name, category) => {
    if (typeof window.openPaymentModal === 'function') {
      window.openPaymentModal(name, category);
    }
  };

  window.handleEnrollClick = async (name, category) => {
    const auth = getAuth();
    if (!auth || !auth.email) {
      window.location.href = 'login.html';
      return;
    }
    if (typeof window.enrollCourse === 'function') {
      window.enrollCourse(name, category);
    } else {
      const enrollments = getEnrollments ? getEnrollments() : {};
      const email = auth.email.toLowerCase();
      const current = Array.isArray(enrollments[email]) ? enrollments[email] : [];
      if (!current.includes(name)) {
        current.push(name);
        enrollments[email] = current;
        localStorage.setItem(ENROLLMENT_STORE_KEY, JSON.stringify(enrollments));
      }
      // Await this so the redirect below can't cut the write off before
      // the enrollment doc is saved (needed for the Admin Dashboard).
      await recordEnrollment({ email: auth.email, name: auth.name, course: name, category }).catch(() => {});
      window.location.href = `course-detail.html?course=${encodeURIComponent(name)}&category=${encodeURIComponent(category)}`;
    }
  };


  const renderProgramsOverview = () => {
    // Merge default categories (from catalog) with saved categories managed by admin
    const defaultCats = Array.from(new Set((BHF_COURSES || []).map((c) => c.category).filter(Boolean)));
    const savedCats = getSavedCategories().map((c) => c.name).filter(Boolean);
    const categories = Array.from(new Set([...defaultCats, ...savedCats]))
      .filter((category) => (category || '').trim().toLowerCase());

    if (departmentsGrid) {
      departmentsGrid.innerHTML = categories.map((category) => {
        const matching = getProgramCatalog().filter((course) => (course.category || "General") === category);
        return `
          <article class="department-card">
            <img src="${categoryImages[category] || 'https://images.unsplash.com/photo-1552664730-d307ca884978?auto=format&fit=crop&w=600&q=80'}" alt="${category}">
            <div class="department-card-content">
              <h3>${category}</h3>
              <p>${matching.length} courses available for ${category.toLowerCase()}.</p>
              <button class="btn btn-explore" type="button" data-category="${category}">Explore</button>
            </div>
          </article>
        `;
      }).join("");

      departmentsGrid.querySelectorAll(".btn-explore").forEach((button) => {
        button.addEventListener("click", () => {
          const category = button.dataset.category;
          if (category && typeof window.openCourseModal === "function") {
            window.openCourseModal(category);
          }
        });
      });
    }

    if (countLabel) {
      countLabel.textContent = `${getProgramCatalog().length} Courses available`;
    }
    // Populate filter select with the same categories list
    if (filter) {
      const opts = ['All', ...categories];
      filter.innerHTML = opts.map((o) => `<option value="${o}">${o}</option>`).join('');
    }
  };

  const renderProgramCourses = () => {
    if (!grid) return;

    const query = (search?.value || "").toLowerCase();
    const selected = filter?.value || "All";
    const auth = getAuth();

    const filtered = getProgramCatalog().filter((course) => {
      const textValues = [course.title, course.description, course.category, course.level, course.duration].filter(Boolean);
      const matchesQuery = textValues.some((value) => value.toLowerCase().includes(query));
      const categoryMatches = !activeCategory || (course.category || "General") === activeCategory;
      const matchesFilter = selected === "All" || course.category === selected;
      return matchesQuery && categoryMatches && matchesFilter;
    });

    const orderedCourses = [...filtered].sort((a, b) => {
      const aPriority = a.accessRule === "free" ? 0 : 1;
      const bPriority = b.accessRule === "free" ? 0 : 1;
      return aPriority - bPriority;
    });

    grid.innerHTML = orderedCourses.length
      ? orderedCourses
          .map(
            (course) => {
              const isFree = course.accessRule === 'free' || course.accessRule === 'paid'
                ? course.accessRule === 'free'
                : (course.level && course.level.toLowerCase() === 'beginner');
              const buttonText = isFree ? 'Enroll Now →' : 'Pay to Enroll →';
              const titleEscaped = (course.title || '').replace(/'/g, "\\'").replace(/"/g, '&quot;');
              const categoryEscaped = (course.category || '').replace(/'/g, "\\'").replace(/"/g, '&quot;');
              const onClickHandler = isFree 
                ? `handleEnrollClick('${titleEscaped}', '${categoryEscaped}')`
                : `handlePayClick('${titleEscaped}', '${categoryEscaped}')`;
              return `
              <article class="course-card category-${(course.category || 'general').replace(/\s+/g, "-").replace(/[^a-zA-Z0-9-]/g, "").toLowerCase()}">
                ${course.img ? `<img src="${course.img}" alt="${course.title}" class="course-card-image" />` : ''}
                <div class="course-card-content">
                  <h3>${course.title}</h3>
                  <p>${course.description}</p>
                  <div class="course-meta">
                    <span class="pill">${course.category}</span>
                    <span class="pill">${course.level || 'Intermediate'}</span>
                    <span class="pill">${course.duration || '4 Weeks'}</span>
                    <span class="pill ${course.accessRule === 'free' ? 'pill-active' : ''}">${course.accessRule === 'free' ? 'Free' : 'Paid'}</span>
                  </div>
                  <button class="btn btn-primary" type="button" onclick="${onClickHandler}">${buttonText}</button>
                </div>
              </article>
            `;
            }
          )
          .join("")
      : '<p class="form-note">No courses match your search yet.</p>';
  };

  const openProgramCategory = (category) => {
    activeCategory = category;
    const modal = document.getElementById("courseModal");
    const title = document.getElementById("courseModalTitle");
    if (title) {
      title.textContent = `${category} Courses`;
    }
    if (modal) {
      modal.hidden = false;
      document.body.style.overflow = "hidden";
    }
    renderProgramCourses();
  };

  window.openCourseModal = openProgramCategory;

  // Close course modal functionality
  const courseModal = document.getElementById("courseModal");
  const closeModalBtn = courseModal?.querySelector(".close-modal-btn");
  const modalBackdrop = courseModal?.querySelector(".course-modal-backdrop");

  const closeCourseModal = () => {
    if (courseModal) {
      courseModal.hidden = true;
      document.body.style.overflow = "auto";
      activeCategory = null;
    }
  };

  if (closeModalBtn) {
    closeModalBtn.addEventListener("click", closeCourseModal);
  }

  if (modalBackdrop) {
    modalBackdrop.addEventListener("click", closeCourseModal);
  }

  // Close modal on Escape key
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && courseModal && !courseModal.hidden) {
      closeCourseModal();
    }
  });

  search?.addEventListener("input", renderProgramCourses);
  filter?.addEventListener("change", renderProgramCourses);
  renderProgramsOverview();
  renderProgramCourses();
  window.renderCourses = renderProgramCourses;
  window.renderDepartments = renderProgramsOverview;

  if (window.dataReadyPromise) {
    window.dataReadyPromise.then(() => {
      renderProgramsOverview();
      renderProgramCourses();
    }).catch((err) => console.error('Failed to refresh programs after data load', err));
  }

  const schedule = document.getElementById("exam-schedule");
  if (schedule) {
    schedule.textContent = isAuthenticated()
      ? "No exams are scheduled yet. Please check back soon for certification dates."
      : "Sign in to view upcoming certification exam dates.";
  }
}

if (page === "login") {
  if (isAuthenticated()) {
    const auth = getAuth();
    // Admins are kept on the login page (instead of being redirected)
    // so they can use the same "Edit Mode" / "Undo" inline editing
    // tools that appear on the other public pages.
    if (auth.role !== "admin") {
      window.location.href = getPostAuthHref(auth.role);
    }
  }

  const form = document.getElementById("login-form");
  bindLoginForm();

  if (isAdmin() && form) {
    const adminHint = document.createElement('p');
    adminHint.className = 'form-note success';
    adminHint.textContent = 'Admin users can edit content from the admin panel after login.';
    form.parentNode?.insertBefore(adminHint, form.nextSibling);
  }
}

if (page === "dashboard") {
  const authProfile = getAuth();
  const welcome = document.getElementById("dashboard-welcome");
  const logoutButton = document.getElementById("logout-button");
  const adminPanelAction = document.getElementById("admin-panel-action");

  if (!authProfile) {
    window.location.href = "login.html";
    return;
  }
  if (authProfile.role === "admin" || authProfile.role === "instructor") {
    window.location.href = getPortalHref(authProfile.role);
    return;
  }

  const enrollments = getEnrollments();
  const userEmail = authProfile.email.toLowerCase();
  const userEnrolls = Array.isArray(enrollments[userEmail]) ? enrollments[userEmail] : [];
  const certificates = getUserCertificates(authProfile.email);

  if (welcome) {
    const enrollments = getEnrollments();
    const userEmail = authProfile.email.toLowerCase();
    const userEnrolls = Array.isArray(enrollments[userEmail]) ? enrollments[userEmail] : [];
    const certificates = getUserCertificates(authProfile.email);

    if (welcome) {
      welcome.textContent = `Welcome back, ${authProfile.name.split(" ")[0]}!`;
    }

    const profilePhone = document.getElementById("contact-number");
    const dashboardContactNumber = document.getElementById("dashboard-contact-number");
    const profileFirstName = document.getElementById("first-name");
    const profileLastName = document.getElementById("last-name");
    const profileEmailAddress = document.getElementById("email-address");
    const profileForm = document.getElementById("basic-info-form");
    const basicInfoNote = document.getElementById("basic-info-note");
    const dashboardAvatar = document.getElementById("dashboard-avatar");
    const profileImageInput = document.getElementById("profile-image-input");

    const setDashboardProfile = () => {
      const activeUser = getAuth();
      const fullName = activeUser?.name?.trim() || (activeUser?.email ? activeUser.email.split("@")[0] : "Learner");
      const nameParts = fullName.split(/\s+/).filter(Boolean);
      const firstName = nameParts[0] || "";
      const lastName = nameParts.slice(1).join(" ") || "";
      const initials = nameParts.slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "U";
      const photoUrl = activeUser?.photoURL || getStoredProfilePhoto(activeUser?.uid) || "";
      const contactNumber = activeUser?.uid ? getUserContact(activeUser.uid) : "";

          const dashboardGreeting = document.querySelector('.dashboard-profile-welcome');
      if (dashboardGreeting) dashboardGreeting.textContent = "Welcome back,";
      if (welcome) welcome.textContent = firstName || "Learner";
      if (dashboardAvatar) {
        dashboardAvatar.textContent = photoUrl ? "" : initials;
        dashboardAvatar.style.backgroundImage = photoUrl ? `url('${photoUrl}')` : "";
        dashboardAvatar.style.backgroundSize = photoUrl ? "cover" : "";
        dashboardAvatar.style.backgroundPosition = photoUrl ? "center" : "";
        dashboardAvatar.style.color = photoUrl ? "transparent" : "";
      }
      if (profileFirstName) profileFirstName.value = firstName;
      if (profileLastName) profileLastName.value = lastName;
      if (profileEmailAddress) profileEmailAddress.value = activeUser?.email || "";
      if (profilePhone) profilePhone.value = contactNumber;
      if (dashboardContactNumber) dashboardContactNumber.textContent = contactNumber || "Add your contact number";
    };

    setDashboardProfile();

    if (dashboardAvatar && profileImageInput) {
      dashboardAvatar.addEventListener("click", () => profileImageInput.click());
      dashboardAvatar.style.cursor = "pointer";
      dashboardAvatar.title = "Change profile photo";
    }

    if (profileForm && profileForm.dataset.bound !== "true") {
      profileForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const activeUser = getAuth();
        const firstNameValue = profileFirstName?.value.trim() || "";
        const lastNameValue = profileLastName?.value.trim() || "";
        const nextName = [firstNameValue, lastNameValue].filter(Boolean).join(" ") || activeUser?.email?.split("@")[0] || "Learner";
        const nextContact = profilePhone?.value.trim() || "";

        if (!firstNameValue) {
          setFormNote(basicInfoNote, "Please enter your first name.", "error");
          return;
        }

        const submitButton = profileForm.querySelector('button[type="submit"]');
        if (submitButton) submitButton.disabled = true;

        try {
          const firebaseUser = auth?.currentUser || null;
          if (firebaseUser && firebaseUser.displayName !== nextName) {
            await updateProfile(firebaseUser, { displayName: nextName });
          }

          if (activeUser?.uid) {
            saveUserContact(activeUser.uid, nextContact);
          }

          currentUser = {
            ...(currentUser || {}),
            name: nextName,
            email: activeUser?.email || currentUser?.email || ""
          };

          setDashboardProfile();
          updateHeaderAuthLink();
          setFormNote(basicInfoNote, "Profile updated successfully.", "success");
        } catch (error) {
          console.error("Failed to update profile", error);
          setFormNote(basicInfoNote, "We couldn't save your profile right now.", "error");
        } finally {
          if (submitButton) submitButton.disabled = false;
        }
      });

      profileForm.dataset.bound = "true";
    }

    // --- Dashboard tab switching ---
    const tabs = Array.from(document.querySelectorAll('.dashboard-tab'));
    const panels = Array.from(document.querySelectorAll('.dashboard-panel-card'));
    const showPanel = (selector) => {
      panels.forEach((p) => p.classList.add('hidden'));
      const target = document.querySelector(selector);
      if (target) target.classList.remove('hidden');
    };

    tabs.forEach((tab) => {
      tab.addEventListener('click', (e) => {
        e.preventDefault();
        tabs.forEach(t => t.classList.remove('is-active'));
        tab.classList.add('is-active');
        const target = tab.dataset.target || null;
        if (target) {
          showPanel(target);
          // When opening achievements, ensure achievements are rendered
          if (target === '#achievements-panel') {
            const grid = document.getElementById('achievements-grid');
            if (grid) {
              // re-render existing certificates (script already populates on load)
            }
          }
        }
      });
    });

    // Show only the initially-active panel on page load
    (function initActivePanel() {
      const active = document.querySelector('.dashboard-tab.is-active');
      const target = active?.dataset?.target || '#profile-panel';
      showPanel(target);
    })();

    // Populate Learning History panel
    const learningList = document.getElementById('learning-history-list');
    if (learningList) {
      if (!userEnrolls || !userEnrolls.length) {
        learningList.innerHTML = `
          <div class="learning-history-empty">
            <h4>Learning History</h4>
            <p>No learning history found. Enroll in courses to see progress here.</p>
          </div>
        `;
      } else {
        learningList.innerHTML = `<ul class="learning-history-list">${userEnrolls.map((enrollment) => {
          const title = typeof enrollment === 'string'
            ? enrollment
            : (enrollment?.title || enrollment?.course || String(enrollment || 'Untitled Course'));
          const status = typeof enrollment === 'object' && enrollment?.status ? enrollment.status : 'In progress';
          return `
            <li class="learning-history-item">
              <div class="learning-history-details">
                <strong>${escapeHtml(title)}</strong>
                <span class="learning-history-meta">${escapeHtml(status)}</span>
              </div>
              <a class="btn btn-secondary" href="course-detail.html?course=${encodeURIComponent(title)}">Continue</a>
            </li>
          `;
        }).join('')}</ul>`;
      }
    }

    if (profileImageInput) {
      profileImageInput.addEventListener("change", async (event) => {
        const [file] = event.target.files || [];
        if (!file) return;

        const firebaseUser = auth?.currentUser || getAuth() || null;
        if (!firebaseUser) {
          setFormNote(basicInfoNote, "Please sign in again before changing your photo.", "error");
          return;
        }

        const submitButton = profileForm?.querySelector('button[type="submit"]');
        if (submitButton) submitButton.disabled = true;

        const reader = new FileReader();
        reader.onload = async () => {
          const localPhotoUrl = reader.result;
          saveStoredProfilePhoto(firebaseUser.uid, localPhotoUrl);
          currentUser = {
            ...(currentUser || {}),
            uid: firebaseUser.uid,
            name: currentUser?.name || firebaseUser.displayName || "",
            email: currentUser?.email || firebaseUser.email || "",
            photoURL: localPhotoUrl
          };
          setDashboardProfile();
          updateHeaderAuthLink();

          const imageName = `${firebaseUser.uid || 'guest'}-${Date.now()}-${file.name}`;
          const storageRef = ref(storage, `profile-images/${imageName}`);

          try {
            await uploadBytes(storageRef, file);
            const photoURL = await getDownloadURL(storageRef);
            await updateProfile(firebaseUser, { photoURL });
            saveStoredProfilePhoto(firebaseUser.uid, photoURL);
            currentUser = {
              ...(currentUser || {}),
              photoURL
            };
            setDashboardProfile();
            updateHeaderAuthLink();
            setFormNote(basicInfoNote, "Profile photo updated successfully.", "success");
          } catch (error) {
            console.error("Failed to upload profile photo", error);
            setFormNote(basicInfoNote, "Photo saved on this device and will appear immediately.", "success");
          } finally {
            if (submitButton) submitButton.disabled = false;
            if (profileImageInput) profileImageInput.value = "";
          }
        };
        reader.readAsDataURL(file);
      });
    }

    /* ---------- Achievements / Badges grid ---------- */
    const achievementsGrid = document.getElementById("achievements-grid");
    const certificateIconSvg = `
      <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="22" cy="24" r="12" stroke="currentColor" stroke-width="2.4" />
        <path d="M22 12 L24.5 18 L31 18.5 L26 22.5 L27.5 29 L22 25.5 L16.5 29 L18 22.5 L13 18.5 L19.5 18 Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
        <path d="M16 33 L13 44 L22 40 L31 44 L28 33" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />
        <line x1="38" y1="18" x2="54" y2="18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
        <line x1="38" y1="26" x2="54" y2="26" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
        <line x1="38" y1="34" x2="48" y2="34" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
      </svg>`;

    // Renders the HTML markup for a single achievement/certificate card.
    const renderAchievementCardHtml = (cert) => `
      <article class="achievement-card" data-course="${escapeHtml(cert.course)}" data-date="${escapeHtml(cert.date)}" data-code="${escapeHtml(cert.code)}" tabindex="0" role="button" aria-label="View details for ${escapeHtml(cert.course)}">
        <div class="achievement-card-body">
          <span class="achievement-tag">Certificate</span>
          <div class="achievement-icon-rect">${certificateIconSvg}</div>
          <span class="achievement-category">COURSE</span>
          <h4 class="achievement-title" title="${escapeHtml(cert.course)}">${escapeHtml(cert.course)}</h4>
          <div class="achievement-actions"><button class="btn btn-primary" type="button" data-action="view-certificate" aria-label="View certificate for ${escapeHtml(cert.course)}">View Certificate</button></div>
        </div>
        <div class="achievement-footer">Issued On: <strong>${escapeHtml(cert.date)}</strong></div>
      </article>`;

    /* ---------- Achievement detail modal (course info) ---------- */
    const achievementDetailModal = document.getElementById("achievement-detail-modal");
    const achievementDetailTitle = document.getElementById("achievement-detail-title");
    const achievementDetailContent = document.getElementById("achievement-detail-content");
    const achievementDetailClose = document.getElementById("achievement-detail-close");

    const openAchievementDetail = (courseTitle, issuedDate) => {
      if (!achievementDetailModal) return;
      const catalog = getCourseCatalog();
      const course = catalog.find((c) => normalizeCourseTitle(c.title) === normalizeCourseTitle(courseTitle)) || {};

      const academy = course.category || "General";
      const duration = course.duration || "4 Weeks";
      const desc = course.desc || "Continue learning and build your foundational skills.";
      const skills = Array.isArray(course.learning) && course.learning.length
        ? course.learning
        : [courseTitle];
      const courseImage = course.img || course.image || "";

      achievementDetailTitle.textContent = courseTitle;
      achievementDetailContent.innerHTML = `
        ${courseImage ? `<img src="${courseImage}" alt="${escapeHtml(courseTitle)}" class="achievement-detail-image" />` : ""}
        <div class="achievement-detail-top">
          <div class="achievement-detail-icon">${certificateIconSvg}</div>
          <div>
            <a class="achievement-detail-link" href="course-detail.html?course=${encodeURIComponent(courseTitle)}" target="_blank" rel="noopener">
              ${escapeHtml(courseTitle)}
              <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                <path d="M14 5h5v5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M19 5L10 14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </a>
            <p class="achievement-detail-desc">${escapeHtml(desc)}</p>
          </div>
        </div>
        <div class="achievement-detail-stats">
          <div>
            <div class="achievement-detail-stat-label">Issued Date</div>
            <div class="achievement-detail-stat-value">${escapeHtml(issuedDate)}</div>
          </div>
          <div>
            <div class="achievement-detail-stat-label">Duration</div>
            <div class="achievement-detail-stat-value">${escapeHtml(duration)}</div>
          </div>
          <div>
            <div class="achievement-detail-stat-label">Academy</div>
            <div class="achievement-detail-stat-value">${escapeHtml(academy)}</div>
          </div>
        </div>
        <div class="achievement-detail-skills-label">Skills You Learn</div>
        <ul class="achievement-detail-skills-list">
          ${skills.map((skill) => `<li>${escapeHtml(skill)}</li>`).join("")}
        </ul>
      `;
      achievementDetailModal.classList.remove("hidden");
    };

    const closeAchievementDetail = () => {
      achievementDetailModal?.classList.add("hidden");
    };
    achievementDetailClose?.addEventListener("click", closeAchievementDetail);
    achievementDetailModal?.addEventListener("click", (e) => {
      if (e.target === achievementDetailModal) closeAchievementDetail();
    });

    /* ---------- Certificate modal (the actual certificate image) ---------- */
    const openCertificateModal = (cert) => {
      const certificateModal = document.getElementById('certificate-modal');
      const certificateModalContent = document.getElementById('certificate-modal-content');
      if (!certificateModal || !certificateModalContent || !cert) return;

      const safeName = escapeHtml(cert.name || (currentUser && currentUser.name) || 'Recipient Name');
      const safeDate = escapeHtml(cert.date || '—');
      const safeCode = escapeHtml(cert.code || '');
      let expiryDate = new Date(cert.expiry || cert.date || Date.now());
      if (Number.isNaN(expiryDate.getTime())) {
        expiryDate = new Date();
      }
      if (!cert.expiry) {
        expiryDate.setFullYear(expiryDate.getFullYear() + 1);
      }
      const safeExpiry = escapeHtml(expiryDate.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      }));

      certificateModalContent.innerHTML = `
        <div id="dashboard-certificate-card" class="verified-certificate-wrapper certificate-modal-expanded">
          <div class="certificate-modal-columns">
            <div class="certificate-modal-left">
              <div id="dashboard-certificate-image" class="verified-certificate-card">
                <div class="certificate-inner">
                  <div class="certificate-header">
                    <div class="certificate-logo-rounded">
                      <span class="certificate-logo-text">BHF</span>
                    </div>
                    <div class="certificate-brand-text">
                      <div class="certificate-brand-title">BHF Certification Academy</div>
                      <div class="certificate-brand-subtitle">Training &amp; Certification</div>
                    </div>
                  </div>

                  <div class="certificate-title-block">
                    <h1 class="certificate-main-title">BHF Certifications</h1>
                    <p class="certificate-subtitle">Certificate of Completion</p>
                  </div>

                  <div class="certificate-body">
                    <h2 class="certificate-recipient">${safeName}</h2>
                    <p class="certificate-note">Has successfully completed the certification requirements and is authorized as a verified participant for the following program</p>
                    <div class="certificate-program-row">
                      <div class="certificate-program-text">
                        <strong>${safeCourse}</strong>
                        <p class="certificate-program-meta">Verified certification issued by BHF Certification Academy</p>
                      </div>
                      <svg class="certificate-badge-icon" viewBox="0 0 200 190" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                        <g stroke="var(--cert-accent)" stroke-width="2.4" stroke-linecap="round" fill="none">
                          <path d="M70 150 C40 150 20 130 18 100" />
                          <path d="M30 108 L18 100 L28 92" />
                          <path d="M35 122 L22 116 L30 106" />
                          <path d="M42 135 L28 132 L34 120" />
                          <path d="M52 145 L38 145 L42 132" />
                          <path d="M62 150 L48 152 L50 138" />
                        </g>
                        <g stroke="var(--cert-accent)" stroke-width="2.4" stroke-linecap="round" fill="none">
                          <path d="M130 150 C160 150 180 130 182 100" />
                          <path d="M170 108 L182 100 L172 92" />
                          <path d="M165 122 L178 116 L170 106" />
                          <path d="M158 135 L172 132 L166 120" />
                          <path d="M148 145 L162 145 L158 132" />
                          <path d="M138 150 L152 152 L150 138" />
                        </g>
                        <circle cx="100" cy="80" r="46" fill="var(--accent-dark)" />
                        <circle cx="100" cy="80" r="38" fill="#ffffff" stroke="var(--cert-accent)" stroke-width="2" />
                        <path d="M82 80 L94 92 L120 64" stroke="var(--cert-accent)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none" />
                        <g fill="var(--cert-accent)">
                          <path d="M86 158 l2.4 5 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z" />
                          <path d="M100 162 l2.6 5.4 6 .9-4.3 4.2 1 6-5.3-2.8-5.3 2.8 1-6-4.3-4.2 6-.9z" />
                          <path d="M114 158 l2.4 5 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z" />
                        </g>
                      </svg>
                    </div>
                    <p class="certificate-valid-through">Valid Through <strong>${safeExpiry}</strong></p>
                  </div>

                  <div class="certificate-footer">
                    <div class="certificate-footer-col certificate-footer-left">
                      <p class="certificate-detail-label">Validate this certificate's authenticity at</p>
                      <p class="certificate-verify-link">bhf-training-and-certificate.web.app</p>
                      <p class="certificate-detail-label" style="margin-top:0.6rem;">Certificate ID <span class="certificate-id-value">${safeCode}</span></p>
                      <p class="certificate-detail-label" style="margin-top:0.6rem;">Date Issued <span class="certificate-id-value">${safeDate}</span></p>
                    </div>
                    <div class="certificate-footer-col certificate-footer-right">
                      <svg class="certificate-signature-svg" viewBox="0 0 180 50" xmlns="http://www.w3.org/2000/svg">
                        <path d="M8,35 C16,10 24,42 32,18 C40,-4 46,40 54,22 C62,6 70,32 78,16 C86,2 92,34 100,20 C108,8 114,30 122,18 C128,10 134,24 140,16 C146,10 152,20 158,14" fill="none" stroke="#1a1a1a" stroke-width="2.2" stroke-linecap="round" />
                      </svg>
                      <p class="certificate-detail certificate-signatory">Charles Wang</p>
                      <p class="certificate-detail-label">Program Director</p>
                    </div>
                  </div>
                </div>
                <div class="certificate-ribbon"></div>
              </div>
              <p class="certificate-modal-footnote">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>
                This certificate is digitally verified and secure.
              </p>
            </div>
            <aside class="certificate-modal-right">
              <div class="verified-certificate-info">
                <div class="certificate-status-row">
                  <div class="certificate-status-icon">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>
                  </div>
                  <div class="certificate-status-text">
                    <p class="certificate-status-title">Certificate Verified</p>
                    <p class="certificate-status-sub">This certificate is valid and verified.</p>
                  </div>
                </div>

                <div class="certificate-detail-list">
                  <div class="certificate-detail-item">
                    <div class="certificate-detail-icon">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                    </div>
                    <div class="certificate-detail-text">
                      <span class="detail-label">Date Issued</span>
                      <span class="detail-value">${safeDate}</span>
                    </div>
                  </div>
                  <div class="certificate-detail-item certificate-detail-item--id">
                    <div class="certificate-detail-icon">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"></rect><line x1="6" y1="15" x2="10" y2="15"></line><line x1="14" y1="15" x2="18" y2="15"></line><circle cx="8" cy="10" r="1.5"></circle></svg>
                    </div>
                    <div class="certificate-detail-text certificate-detail-text--id">
                      <span class="detail-label">Certificate ID</span>
                      <div class="certificate-id-box">
                        <span class="detail-value detail-value--code" id="certificate-modal-code-text">${safeCode}</span>
                        <button type="button" class="certificate-id-copy" id="certificate-modal-copy" aria-label="Copy certificate ID">
                          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                        </button>
                      </div>
                    </div>
                  </div>
                  <div class="certificate-detail-item">
                    <div class="certificate-detail-icon">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                    </div>
                    <div class="certificate-detail-text">
                      <span class="detail-label">Expiry Date</span>
                      <span class="detail-value">${safeExpiry}</span>
                    </div>
                  </div>
                </div>

                <div class="verified-certificate-actions certificate-modal-button-row">
                  <button class="btn btn-primary certificate-btn-download" id="certificate-modal-download">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><path d="M7 10l5 5 5-5"></path><path d="M12 15V3"></path></svg>
                    Download Certificate
                  </button>
                </div>
              </div>
            </aside>
          </div>
        </div>
      `;
      certificateModal.classList.remove('hidden');

      // Wire modal buttons. Using onclick (instead of addEventListener) so
      // re-opening the modal doesn't stack up duplicate listeners.
      const closeBtn = document.getElementById('certificate-modal-close');
      const modalBack = document.getElementById('certificate-modal-back');
      const modalDownload = document.getElementById('certificate-modal-download');
      const modalCopy = document.getElementById('certificate-modal-copy');
      const modalWrapper = document.getElementById('certificate-modal');
      if (closeBtn) closeBtn.onclick = () => modalWrapper.classList.add('hidden');
      if (modalBack) modalBack.onclick = () => modalWrapper.classList.add('hidden');
      if (modalDownload) modalDownload.onclick = () => downloadCertificate('dashboard-certificate-image', safeName.replace(/\s+/g, '-'));
      if (modalCopy) {
        modalCopy.onclick = () => {
          const codeText = document.getElementById('certificate-modal-code-text')?.textContent || '';
          if (navigator.clipboard && codeText) {
            navigator.clipboard.writeText(codeText).then(() => {
              modalCopy.classList.add('is-copied');
              setTimeout(() => modalCopy.classList.remove('is-copied'), 1500);
            }).catch(() => {});
          }
        };
      }
      if (modalWrapper) {
        modalWrapper.onclick = (ev) => { if (ev.target === modalWrapper) modalWrapper.classList.add('hidden'); };
      }
    };

    // Attaches ONE set of delegated click listeners to the grid container.
    // Because these listen on the stable container (not the individual
    // cards), they keep working correctly even after the grid's innerHTML
    // is completely replaced later (e.g. once certificates finish loading
    // from Firestore). This is what previously caused "View Certificate"
    // to open the wrong (course info) modal: the re-render after Firestore
    // load re-created the cards but wired only a generic click handler
    // that ignored the button.
    let achievementsGridWired = false;
    const wireAchievementsGridOnce = (grid) => {
      if (!grid || achievementsGridWired) return;
      achievementsGridWired = true;

      grid.addEventListener('click', (e) => {
        const viewBtn = e.target.closest('[data-action="view-certificate"]');
        const card = e.target.closest('.achievement-card');
        if (!card) return;

        const code = card.dataset.code;
        const currentCerts = getUserCertificates(authProfile.email);
        const cert = currentCerts.find((c) => String(c.code) === String(code)) || currentCerts[0] || null;

        if (viewBtn) {
          // "View Certificate" button: show the actual certificate image.
          e.stopPropagation();
          if (!cert) {
            alert('Certificate not available');
            return;
          }
          openCertificateModal(cert);
        } else {
          // Clicking elsewhere on the card: show course info detail.
          openAchievementDetail(card.dataset.course || '', card.dataset.date || '');
        }
      });

      grid.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const card = e.target.closest('.achievement-card');
        if (!card) return;
        e.preventDefault();
        openAchievementDetail(card.dataset.course || '', card.dataset.date || '');
      });
    };

    // Renders (or re-renders) the achievements grid for a given list of
    // certificates. Safe to call multiple times (e.g. once immediately,
    // then again once Firestore data has finished loading).
    const renderAchievementsGrid = (certsList) => {
      if (!achievementsGrid) return;
      if (!certsList.length) {
        achievementsGrid.innerHTML = `<p class="achievements-empty">No achievements yet. Complete a course to earn your first certificate.</p>`;
        return;
      }
      achievementsGrid.innerHTML = certsList.map(renderAchievementCardHtml).join("");
      wireAchievementsGridOnce(achievementsGrid);
    };

    // Render a single-certificate view (first certificate) for the Certificate tab
    const certificateView = document.getElementById('certificate-view');
    const renderCertificateView = (cert) => {
      if (!certificateView) return;
      if (!cert) {
        certificateView.innerHTML = '<p class="form-note">You have not earned any certificates yet.</p>';
        return;
      }
      const courseTitle = escapeHtml(cert.course || 'Certificate');
      const issued = escapeHtml(cert.date || '—');
      certificateView.innerHTML = `
        <article class="certificate-card-large">
          <span class="achievement-tag">Certificate</span>
          <div class="certificate-card-inner">
            <div class="certificate-single-icon">${certificateIconSvg}</div>
            <div class="certificate-card-text">
              <div class="certificate-category">COURSE</div>
              <h4 class="certificate-card-title">${courseTitle}</h4>
            </div>
          </div>
          <div class="certificate-card-footer">Issued On: <strong>${issued}</strong></div>
        </article>
        <div class="certificate-single-actions">
          <button class="btn btn-primary" type="button" data-action="open-first-certificate">View Certificate</button>
          <button class="btn" type="button" data-action="view-all-certificates">View all</button>
        </div>`;
    };
    if (certificateView) {
      renderCertificateView(certificates[0]);
      certificateView.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        const action = btn.dataset.action;
        if (action === 'open-first-certificate') {
          const currentCerts = getUserCertificates(authProfile.email);
          if (currentCerts[0]) {
            openCertificateModal(currentCerts[0]);
          } else {
            const firstCard = achievementsGrid?.querySelector('.achievement-card');
            if (firstCard) firstCard.click();
          }
        } else if (action === 'view-all-certificates') {
          const tab = document.querySelector('.dashboard-tab[data-target="#achievements-panel"]');
          if (tab) tab.click();
        }
      });
    }

    // Initial render (may be empty if Firestore certificates haven't loaded yet).
    renderAchievementsGrid(certificates);

    // When certificates load from Firestore, re-render the certificate UI in-place
    certificatesReadyPromise.then(() => {
      try {
        const updated = getUserCertificates(authProfile.email);
        renderAchievementsGrid(updated);
        if (certificateView) {
          try { renderCertificateView(updated[0]); } catch (err) { console.warn(err); }
        }

        const completedCount = document.getElementById('completed-count');
        const inProgressCount = document.getElementById('inprogress-count');
        const certifiedCount = document.getElementById('certified-count');
        if (completedCount) completedCount.textContent = String(updated.length);
        if (inProgressCount) inProgressCount.textContent = String(userEnrolls.length);
        if (certifiedCount) certifiedCount.textContent = String(updated.length);
      } catch (e) {
        console.warn('Error updating certificates UI after load', e);
      }
    });

    const completedCount = document.getElementById("completed-count");
    const inProgressCount = document.getElementById("inprogress-count");
    const certifiedCount = document.getElementById("certified-count");

    if (completedCount) {
      completedCount.textContent = String(certificates.length);
    }
    if (inProgressCount) {
      inProgressCount.textContent = String(userEnrolls.length);
    }
    if (certifiedCount) {
      certifiedCount.textContent = String(certificates.length);
    }

    if (isAdmin() && adminPanelAction) {
      adminPanelAction.classList.remove("hidden");
      adminPanelAction.innerHTML = `
        <div>
          <span class="admin-cta-eyebrow">Admin access</span>
          <h3>Manage courses, programs, and certificates</h3>
          <p>You're signed in as an administrator. Head to the admin editor to add courses or update program content.</p>
        </div>
        <a class="btn btn-primary" href="admin.html">Go to Admin Editor</a>
      `;
    }

    logoutButton?.addEventListener("click", () => {
      clearAuth();
      window.location.href = "login.html";
    });

    /* ---------- Dashboard metric card modals ---------- */
    const dashboardModal = document.getElementById("dashboard-modal");
    const dashboardModalTitle = document.getElementById("dashboard-modal-title");
    const dashboardModalContent = document.getElementById("dashboard-modal-content");
    const dashboardModalClose = document.getElementById("dashboard-modal-close");

    const openDashboardModal = (type) => {
      if (!dashboardModal) return;

      if (type === "certifications") {
        dashboardModalTitle.textContent = "Your Certificates";
        if (!certificates.length) {
          dashboardModalContent.innerHTML = `<p class="form-note">You haven't earned any certificates yet. Pass a course exam to earn one.</p>`;
        } else {
          dashboardModalContent.innerHTML = `<ul class="dashboard-modal-list">${certificates.map((cert) => `
            <li class="dashboard-modal-list-item">
              <div>
                <strong>${escapeHtml(cert.course)}</strong>
                <p class="form-note">ID ${escapeHtml(cert.code)} &middot; ${escapeHtml(cert.date)}</p>
              </div>
              <a class="btn btn-primary" href="course-detail.html?course=${encodeURIComponent(cert.course)}&view=certificate">View Certificate</a>
            </li>`).join("")}</ul>`;
        }
      } else if (type === "completed") {
        dashboardModalTitle.textContent = "Completed Courses";
        if (!certificates.length) {
          dashboardModalContent.innerHTML = `<p class="form-note">No completed courses yet.</p>`;
        } else {
          dashboardModalContent.innerHTML = `<ul class="dashboard-modal-list">${certificates.map((cert) => `
            <li class="dashboard-modal-list-item">
              <div><strong>${escapeHtml(cert.course)}</strong></div>
              <a class="btn btn-secondary" href="course-detail.html?course=${encodeURIComponent(cert.course)}">Open Course</a>
            </li>`).join("")}</ul>`;
        }
      } else if (type === "in-progress") {
        dashboardModalTitle.textContent = "Courses In Progress";
        if (!userEnrolls.length) {
          dashboardModalContent.innerHTML = `<p class="form-note">No courses in progress yet. Explore the programs page to enroll.</p>`;
        } else {
          dashboardModalContent.innerHTML = `<ul class="dashboard-modal-list">${userEnrolls.map((title) => `
            <li class="dashboard-modal-list-item">
              <div><strong>${escapeHtml(title)}</strong></div>
              <a class="btn btn-secondary" href="course-detail.html?course=${encodeURIComponent(title)}">Continue</a>
            </li>`).join("")}</ul>`;
        }
      } else {
        return;
      }

      dashboardModal.classList.remove("hidden");
    };

    const closeDashboardModal = () => {
      dashboardModal?.classList.add("hidden");
    };

    document.querySelectorAll("[data-modal]").forEach((btn) => {
      btn.addEventListener("click", () => openDashboardModal(btn.dataset.modal));
    });
    dashboardModalClose?.addEventListener("click", closeDashboardModal);
    dashboardModal?.addEventListener("click", (e) => {
      if (e.target === dashboardModal) closeDashboardModal();
    });
    // Actions in certificate view
    document.querySelectorAll('[data-action="open-first-certificate"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const firstCard = document.querySelector('#achievements-grid .achievement-card');
        if (firstCard) firstCard.click();
        else openDashboardModal('certifications');
      });
    });
    document.querySelectorAll('[data-action="view-learning-history"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = document.querySelector('.dashboard-tab[data-target="#learning-history-panel"]');
        if (tab) tab.click();
      });
    });
  }
}

if (page === "admin") {
  const auth = getAuth();
  const isLocalPreview = window.location.protocol === "file:" || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";

  if (!isLocalPreview && !auth) {
    window.location.href = "login.html";
    return;
  }

  if (!isLocalPreview && !isAdmin()) {
    window.location.href = "dashboard.html";
    return;
  }

  // Optimistic render: populate admin stat cards immediately from any
  // available in-memory caches or localStorage so the UI doesn't show
  // zeros while remote reads complete.
  (function renderAdminStatsFromCache() {
    try {
      const elUsers = document.getElementById('adx-stat-users');
      const elInstructors = document.getElementById('adx-stat-instructors');
      const elCourses = document.getElementById('adx-stat-courses');
      const elQuizzes = document.getElementById('adx-stat-quizzes');
      const elCerts = document.getElementById('adx-stat-certificates');
      const elEnrolls = document.getElementById('adx-stat-enrollments');

      // In-memory caches populated by background loaders (may be empty)
      const instructorsCount = (typeof instructorsCache !== 'undefined' && Array.isArray(instructorsCache)) ? instructorsCache.length : (typeof getInstructors === 'function' ? getInstructors().length : 0);
      const coursesCount = (typeof coursesCache !== 'undefined' && Array.isArray(coursesCache)) ? coursesCache.length : (typeof getCourseCatalog === 'function' ? getCourseCatalog().length : 0);
      const certsCount = (typeof certificatesCache !== 'undefined' && Array.isArray(certificatesCache)) ? certificatesCache.length : (typeof getCertificates === 'function' ? getCertificates().length : 0);
      const enrollmentsLocal = (function() {
        if (typeof enrollmentsCache !== 'undefined' && Array.isArray(enrollmentsCache) && enrollmentsCache.length) return enrollmentsCache.length;
        try {
          const raw = localStorage.getItem(ENROLLMENT_STORE_KEY);
          if (!raw) return 0;
          const parsed = JSON.parse(raw);
          return Object.values(parsed).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
        } catch { return 0; }
      })();

      if (elInstructors) elInstructors.textContent = String(instructorsCount || 0);
      if (elCourses) elCourses.textContent = String(coursesCount || 0);
      if (elCerts) elCerts.textContent = String(certsCount || 0);
      if (elEnrolls) elEnrolls.textContent = String(enrollmentsLocal || 0);

      // Quizzes count is harder to snapshot without a cache; leave as-is
      // if not available. If a global `QUESTION_BANK` or similar exists,
      // it could be used here.
    } catch (e) {
      console.warn('renderAdminStatsFromCache failed', e);
    }
  })();

  {
    const adminForm = document.getElementById("admin-form");
    const pageSelect = document.getElementById("admin-page");
    const selectorInput = document.getElementById("admin-selector");
    const contentTypeSelect = document.getElementById("admin-content-type");
    const contentInput = document.getElementById("admin-content");
    const saveButton = document.getElementById("admin-save");
    const removeButton = document.getElementById("admin-remove");
    const clearButton = document.getElementById("admin-clear");
    const overridesList = document.getElementById("admin-overrides");
    const adminNote = document.getElementById("admin-note");
    const templateForm = document.getElementById("template-form");
    const templateTitle = document.getElementById("template-title");
    const templateSubtitle = document.getElementById("template-subtitle");
    const templateNoteInput = document.getElementById("template-note-text");
    const templateProgramLabel = document.getElementById("template-program-label");
    const templateProgramMeta = document.getElementById("template-program-meta");
    const templateSignatory = document.getElementById("template-signatory");
    const templateStatus = document.getElementById("template-form-note");
      const materialsForm = document.getElementById('materials-form');
      const courseSelect = document.getElementById('admin-course-select');
      const materialsFileInput = document.getElementById('admin-course-material-file');
      const materialsNote = document.getElementById('materials-note');

    const loadTemplateForm = () => {
      if (!templateTitle) return;
      const template = getCertificateTemplate();
      templateTitle.value = template.title;
      templateSubtitle.value = template.subtitle;
      templateNoteInput.value = template.note;
      templateProgramLabel.value = template.programLabel;
      templateProgramMeta.value = template.programMeta;
      templateSignatory.value = template.signatory;
      if (templateStatus) {
        templateStatus.textContent = "Loaded current certificate template.";
        templateStatus.className = "form-note success";
      }
    };

    const showTemplateStatus = (message, type = "success") => {
      if (!templateStatus) return;
      templateStatus.textContent = message;
      templateStatus.className = `form-note ${type}`;
    };

    const renderOverrides = () => {
    const overrides = getContentOverrides();
    const selectedPage = pageSelect?.value || "home";
    const pageOverrides = overrides[selectedPage] || {};

    if (!overridesList) return;
    overridesList.innerHTML = Object.keys(pageOverrides).length
      ? Object.entries(pageOverrides)
          .map(([selector, entry]) => {
            const displayValue = entry?.type === "image"
              ? `Image URL: ${entry.value}`
              : `${entry?.value}`;
            return `
              <div class="override-item">
                <strong>${selector}</strong>
                <p>${displayValue.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
                <button type="button" data-selector="${selector}">Edit</button>
                <button type="button" data-remove-selector="${selector}">Remove</button>
              </div>
            `;
          })
          .join("")
      : '<p class="form-note">No saved overrides for this page yet.</p>';
  };

  const showAdminNote = (message, type = "success") => {
    if (!adminNote) return;
    adminNote.textContent = message;
    adminNote.className = `form-note ${type}`;
  };

  pageSelect?.addEventListener("change", renderOverrides);

  saveButton?.addEventListener("click", async (event) => {
    event.preventDefault();
    const targetPage = pageSelect?.value || "home";
    const selector = selectorInput?.value.trim();
    const contentType = contentTypeSelect?.value || "text";
    const content = contentInput?.value.trim() || "";
    const isEditingCurrentPage = targetPage === page;

    if (!selector || !content) {
      showAdminNote("Enter a page and selector plus new content before saving.", "error");
      return;
    }

    if (contentType === "image" && !isValidImageUrl(content)) {
      showAdminNote("Enter a valid image URL to update photos.", "error");
      return;
    }

    const elements = isEditingCurrentPage ? Array.from(document.querySelectorAll(selector)) : [];
    if (isEditingCurrentPage && !elements.length) {
      showAdminNote("No matching page elements were found for that selector on the current page.", "error");
      return;
    }

    if (isEditingCurrentPage && contentType === "image") {
      const invalidImage = elements.some((element) => element.tagName !== "IMG");
      if (invalidImage) {
        showAdminNote("Photo URL updates only apply to <img> elements.", "error");
        return;
      }
    }

    if (isEditingCurrentPage && contentType === "text") {
      const invalidText = elements.some((element) => !ADMIN_TEXT_TAGS.includes(element.tagName));
      if (invalidText) {
        showAdminNote("Text updates only apply to visible text elements such as headings, paragraphs, and links.", "error");
        return;
      }
    }

    const result = await saveContentOverride(targetPage, selector, content, contentType);
    if (result.synced) {
      showAdminNote(
        isEditingCurrentPage
          ? "Content override saved and applied to this page."
          : "Content override saved. It will take effect when the selected page is loaded.",
        "success"
      );
    } else if (result.reason === "not-signed-in") {
      showAdminNote("Saved on this browser only — sign in as admin to save it for everyone.", "error");
    } else {
      showAdminNote("Applied here, but saving to the server failed. It won't survive a reload or show on other devices.", "error");
    }
    renderOverrides();
  });

  removeButton?.addEventListener("click", (event) => {
    event.preventDefault();
    const targetPage = pageSelect?.value || "home";
    const selector = selectorInput?.value.trim();

    if (!selector) {
      showAdminNote("Enter the selector to remove.", "error");
      return;
    }

    clearContentOverride(targetPage, selector);
    showAdminNote("Content override removed.", "success");
    renderOverrides();
  });

  clearButton?.addEventListener("click", (event) => {
    event.preventDefault();
    const targetPage = pageSelect?.value || "home";
    const overrides = getContentOverrides();
    if (overrides[targetPage]) {
      delete overrides[targetPage];
      localStorage.setItem(CONTENT_STORE_KEY, JSON.stringify(overrides));
      showAdminNote("All overrides removed for this page.", "success");
      renderOverrides();
    }
  });

  templateForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!templateTitle || !templateSubtitle || !templateNoteInput || !templateProgramLabel || !templateProgramMeta || !templateSignatory) {
      showTemplateStatus("Template fields are not available.", "error");
      return;
    }

    saveCertificateTemplate({
      title: templateTitle.value.trim() || defaultCertificateTemplate.title,
      subtitle: templateSubtitle.value.trim() || defaultCertificateTemplate.subtitle,
      note: templateNoteInput.value.trim() || defaultCertificateTemplate.note,
      programLabel: templateProgramLabel.value.trim() || defaultCertificateTemplate.programLabel,
      programMeta: templateProgramMeta.value.trim() || defaultCertificateTemplate.programMeta,
      signatory: templateSignatory.value.trim() || defaultCertificateTemplate.signatory
    });

    showTemplateStatus("Certificate template saved successfully.", "success");
  });

  document.getElementById("template-reset")?.addEventListener("click", (event) => {
    event.preventDefault();
    resetCertificateTemplate();
    loadTemplateForm();
    showTemplateStatus("Certificate template reset to defaults.", "success");
  });

  loadTemplateForm();

    // Populate course select with available courses (merged catalog)
    const populateAdminCourseSelect = () => {
      if (!courseSelect) return;
      const catalog = typeof getCourseCatalog === 'function' ? getCourseCatalog() : (window.BHF_COURSES || []);
      courseSelect.innerHTML = '<option value="">Select a course</option>' + catalog.map((c) => {
        const title = (c.title || c.course || '').trim();
        return `<option value="${escapeHtml(title)}">${escapeHtml(title)}</option>`;
      }).join('');
    };
    populateAdminCourseSelect();

    // Upload PDF and attach to course document
    materialsForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!courseSelect || !materialsFileInput) return;
      const courseTitle = (courseSelect.value || '').trim();
      const file = materialsFileInput.files && materialsFileInput.files[0];
      if (!courseTitle) {
        if (materialsNote) { materialsNote.textContent = 'Select a target course.'; materialsNote.className = 'form-note error'; }
        return;
      }
      if (!file) {
        if (materialsNote) { materialsNote.textContent = 'Choose a PDF file to upload.'; materialsNote.className = 'form-note error'; }
        return;
      }

      try {
        const adminUser = getAuth();
        if (!adminUser) {
          if (materialsNote) { materialsNote.textContent = 'Please sign in as admin first.'; materialsNote.className = 'form-note error'; }
          return;
        }

        // If this is a course PDF, also attempt to auto-parse modules and exam questions.
        let parsedCourseData = null;
        try {
          parsedCourseData = await parseCoursePdfIntoCourseData({ file });
        } catch (parseError) {
          console.warn('PDF parsing failed for admin upload:', parseError);
        }

        // Upload to Firebase Storage
        const fileName = `${courseTitle.replace(/[^a-z0-9]/gi, '_')}_${Date.now()}.pdf`;
        const storageRef = ref(storage, `course-materials/${fileName}`);
        await uploadBytes(storageRef, file);
        const downloadUrl = await getDownloadURL(storageRef);

        // Build the update payload. Always save the file URL, and add parsed
        // modules/questions if PDF parsing was successful.
        const courseUpdates = { materialsUrl: downloadUrl };
        if (parsedCourseData?.modules?.length) {
          courseUpdates.modules = parsedCourseData.modules;
        }
        if (parsedCourseData?.questions?.length) {
          courseUpdates.questions = parsedCourseData.questions;
        }

        const existing = typeof findSavedCourse === 'function' ? findSavedCourse(courseTitle) : null;
        if (existing) {
          await updateSavedCourse(courseTitle, courseUpdates);
        } else {
          await addSavedCourse({ title: courseTitle, ...courseUpdates });
        }

        if (materialsNote) {
          materialsNote.textContent = parsedCourseData && (parsedCourseData.modules.length || parsedCourseData.questions.length)
            ? 'PDF uploaded, parsed, and attached to course.'
            : 'PDF uploaded and attached to course.';
          materialsNote.className = 'form-note success';
        }
        // Refresh course catalog in page
        if (typeof loadCoursesCache === 'function') await loadCoursesCache();
        populateAdminCourseSelect();
      } catch (err) {
        console.error('Failed to upload course PDF', err);
        if (materialsNote) { materialsNote.textContent = 'Upload failed. See console for details.'; materialsNote.className = 'form-note error'; }
      }
      materialsFileInput.value = '';
    });

  // Category manager (admin-only)
  const categoryForm = document.getElementById('category-form');
  const categoryNameInput = document.getElementById('category-name');
  const categoryItems = document.getElementById('category-items');
  const categoryNote = document.getElementById('category-note');

  const showCategoryNote = (msg, type = 'success') => {
    if (!categoryNote) return;
    categoryNote.textContent = msg;
    categoryNote.className = `form-note ${type === 'success' ? 'success' : 'error'}`;
  };

  const renderCategories = () => {
    if (!categoryItems) return;
    const cats = getSavedCategories();
    categoryItems.innerHTML = '';
    if (!cats.length) {
      categoryItems.innerHTML = '<p class="form-note">No categories yet.</p>';
      return;
    }
    cats.forEach((c) => {
      const row = document.createElement('div');
      row.className = 'override-item';
      const name = document.createElement('strong');
      name.textContent = c.name;
      const desc = document.createElement('p');
      desc.textContent = '';
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.dataset.delete = c.name;
      editBtn.textContent = 'Delete';
      row.appendChild(name);
      row.appendChild(desc);
      row.appendChild(editBtn);
      categoryItems.appendChild(row);
    });
  };

    // Admin action info panel (show short descriptions when buttons clicked)
    const adminActionInfo = document.getElementById('admin-action-info');
    const adminActionButtons = Array.from(document.querySelectorAll('.admin-action'));
    const adminCoursePanel = document.getElementById('admin-course-panel');
    const embeddedAddProgramSection = document.getElementById('embedded-add-program');
    const materialsSection = document.querySelector('.materials-uploader');
    const categoryManager = document.getElementById('category-manager');
    const adminActionTexts = {
      'add-program': 'Add Program: Create new certification programs and quickly open the course builder to publish training content.',
      'publish-management': 'Publish Management: Review your live program catalog, update visibility, and keep published courses in sync with your training goals.',
      'upload-materials': 'Upload Course Materials (PDF): Attach a structured course PDF to any program so its modules, quizzes, and exams update automatically.',
      'program-categories': 'Program Categories: Organize your academy with tailored program categories and keep courses easy to find for learners.'
    };

    // Render a list of courses into the admin panel. If `publishedOnly` is
    // true, only show courses that have been saved to Firestore (have an id).
    const renderAdminCoursePanel = (publishedOnly = false) => {
      const panel = document.getElementById('admin-course-list-panel');
      if (!panel) return;
      const all = getCourseCatalog();
      const scoped = publishedOnly ? all.filter((course) => Boolean(course.id)) : all;
      if (!scoped.length) {
        panel.innerHTML = `<p class="form-note">No courses found.</p>`;
        return;
      }
      panel.innerHTML = `<div class="course-grid admin-course-grid">
        ${scoped.map((course) => `
          <article class="course-card admin-course-card">
            <div class="course-body">
              <span class="pill">${escapeHtml(course.category || 'General')}</span>
              ${course.instructorId ? `<span class="pill" style="background:#eef2ff;color:#3730a3;">Instructor: ${escapeHtml(course.instructorName || 'Unknown')}</span>` : ''}
              <h3>${escapeHtml(course.title)}</h3>
              <p>${escapeHtml(course.description || 'No description provided.')}</p>
            </div>
            <div class="course-actions admin-course-actions">
              <a class="btn btn-secondary" href="course-detail.html?course=${encodeURIComponent(course.title)}&category=${encodeURIComponent(course.category || '')}">Preview</a>
              <a class="btn btn-primary" href="add-course.html?edit=${encodeURIComponent(course.title)}">Edit</a>
            </div>
          </article>
        `).join('')}
      </div>`;
    };

    const savedOverridesSection = document.getElementById('saved-overrides-section');

    const hideAllAdminPanels = () => {
      if (adminForm) adminForm.style.display = 'none';
      if (adminCoursePanel) {
        adminCoursePanel.style.display = 'none';
        adminCoursePanel.innerHTML = '';
      }
      if (materialsSection) {
        materialsSection.hidden = true;
        materialsSection.style.display = 'none';
      }
      if (savedOverridesSection) savedOverridesSection.style.display = 'none';
      if (categoryManager) categoryManager.style.display = 'none';
      if (embeddedAddProgramSection) embeddedAddProgramSection.style.display = 'none';
      if (adminActionInfo) adminActionInfo.style.display = 'none';
    };

    const showAdminActionPanel = (key) => {
      const text = adminActionTexts[key] || 'No description available.';
      hideAllAdminPanels();

      if (adminActionInfo) {
        adminActionInfo.innerHTML = `<h3>${adminActionButtons.find((btn) => btn.dataset.action === key)?.textContent || 'Admin Action'}</h3><p class="form-note">${escapeHtml(text)}</p>`;
        adminActionInfo.style.display = '';
      }

      if (key === 'add-program') {
        if (embeddedAddProgramSection) {
          embeddedAddProgramSection.style.display = 'block';
          embeddedAddProgramSection.style.visibility = 'visible';
          embeddedAddProgramSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }

      if (key === 'publish-management') {
        if (adminCoursePanel) {
          adminCoursePanel.style.display = 'block';
          adminCoursePanel.style.visibility = 'visible';
          adminCoursePanel.innerHTML = '<h2>Published Courses</h2><div id="admin-course-list-panel"></div>';
          renderAdminCoursePanel(true);
          adminCoursePanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }

      if (key === 'upload-materials') {
        if (materialsSection) {
          materialsSection.hidden = false;
          materialsSection.style.display = 'block';
          materialsSection.style.visibility = 'visible';
          materialsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }

      if (key === 'program-categories') {
        if (categoryManager) {
          categoryManager.style.display = 'block';
          categoryManager.style.visibility = 'visible';
          categoryManager.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    };

    adminActionButtons.forEach((btn) => {
      if (btn.dataset.adminActionBound === 'true') return;
      btn.addEventListener('click', () => {
        adminActionButtons.forEach((candidate) => {
          candidate.classList.toggle('is-active', candidate === btn);
        });
        showAdminActionPanel(btn.dataset.action);
      });
      btn.dataset.adminActionBound = 'true';
    });

    window.setupAdminActionPanels = () => {
      const defaultButton = adminActionButtons.find((btn) => btn.dataset.action === 'add-program');
      if (defaultButton) {
        showAdminActionPanel(defaultButton.dataset.action);
      }
    };

    window.setupAdminActionPanels();

  categoryForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = categoryNameInput?.value.trim();
    if (!name) {
      showCategoryNote('Enter a category name.', 'error');
      return;
    }
    try {
      await addSavedCategory(name);
      showCategoryNote(`Category added: ${name}`, 'success');
      categoryNameInput.value = '';
      await loadCategoriesCache();
      renderCategories();
      if (typeof populateCategoryOptions === 'function') populateCategoryOptions();
      showToast(`Category saved: ${name}`, 'success');
    } catch (err) {
      console.error('Failed to save category', err);
      showCategoryNote('Unable to save category.', 'error');
    }
  });

  categoryItems?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const name = btn.dataset.delete;
    if (!name) return;
    const confirmed = window.confirm(`Delete category "${name}"?`);
    if (!confirmed) return;
    try {
      await removeSavedCategory(name);
      await loadCategoriesCache();
      renderCategories();
      if (typeof populateCategoryOptions === 'function') populateCategoryOptions();
      showToast(`Category removed: ${name}`, 'info');
    } catch (err) {
      console.error('Failed to remove category', err);
      showCategoryNote('Unable to remove category.', 'error');
    }
  });

  // Initial render of categories in admin
  renderCategories();

  overridesList?.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const editSelector = target.dataset.selector;
    const removeSelector = target.dataset.removeSelector;
    const currentPage = pageSelect?.value || "home";
    const overrides = getContentOverrides()[currentPage] || {};

    if (editSelector) {
      selectorInput.value = editSelector;
      const entry = overrides[editSelector];
      contentInput.value = entry?.value || "";
      if (contentTypeSelect) {
        contentTypeSelect.value = entry?.type || "text";
      }
      showAdminNote("Loaded override for editing.", "success");
    }

    if (removeSelector) {
      clearContentOverride(currentPage, removeSelector);
      showAdminNote("Override removed.", "success");
      renderOverrides();
    }
  });

  /* =============================================
     Admin Dashboard: Enrollees, Upcoming Exam, Calendar,
     Notifications (Firestore-backed, admin-only panels)
  ============================================= */
  const formatDateLabel = (isoOrDateStr) => {
    if (!isoOrDateStr) return "—";
    const d = new Date(isoOrDateStr);
    if (isNaN(d.getTime())) return String(isoOrDateStr);
    return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  };

  const timeAgo = (isoStr) => {
    if (!isoStr) return "";
    const then = new Date(isoStr).getTime();
    if (isNaN(then)) return "";
    const diffMs = Date.now() - then;
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d ago`;
    return formatDateLabel(isoStr);
  };

  /* ---- Enrollees ---- */
  let enrolleesInitialized = false;
  window.initAdminEnrollees = async () => {
    const wrap = document.getElementById("enrollees-table-wrap");
    const badge = document.getElementById("enrollees-count-badge");
    const search = document.getElementById("enrollees-search");
    const refreshBtn = document.getElementById("enrollees-refresh");
    if (!wrap) return;

    const render = () => {
      const records = getEnrollmentRecords();
      const term = (search?.value || "").trim().toLowerCase();
      const filtered = term
        ? records.filter((r) => [r.name, r.email, r.course, r.category].filter(Boolean).join(" ").toLowerCase().includes(term))
        : records;
      const sorted = [...filtered].sort((a, b) => new Date(b.enrolledAt || 0) - new Date(a.enrolledAt || 0));
      if (badge) badge.textContent = `${records.length} Enrollee${records.length === 1 ? "" : "s"}`;
      if (!sorted.length) {
        wrap.innerHTML = `<p class="form-note">No enrollees ${term ? "match your search" : "yet"}.</p>`;
        return;
      }
      wrap.innerHTML = `
        <table class="dash-table">
          <thead>
            <tr><th>Name</th><th>Email</th><th>Course</th><th>Category</th><th>Enrolled</th><th>Status</th></tr>
          </thead>
          <tbody>
            ${sorted.map((r) => `
              <tr>
                <td>${escapeHtml(r.name || "—")}</td>
                <td>${escapeHtml(r.email || "—")}</td>
                <td>${escapeHtml(r.course || "—")}</td>
                <td><span class="pill">${escapeHtml(r.category || "General")}</span></td>
                <td>${formatDateLabel(r.enrolledAt)}</td>
                <td><span class="dash-status">${escapeHtml(r.status || "in-progress")}</span></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    };

    wrap.innerHTML = `<p class="form-note">Loading enrollees…</p>`;
    await loadEnrollmentsCache();
    render();

    if (!enrolleesInitialized) {
      enrolleesInitialized = true;
      search?.addEventListener("input", render);
      refreshBtn?.addEventListener("click", async () => {
        wrap.innerHTML = `<p class="form-note">Refreshing…</p>`;
        await loadEnrollmentsCache();
        render();
      });
    }
  };

  /* ---- Upcoming Exams ---- */
  let examsInitialized = false;
  window.initAdminExams = async () => {
    const list = document.getElementById("upcoming-exams-list");
    const badge = document.getElementById("exams-count-badge");
    const form = document.getElementById("exam-schedule-form");
    const courseSelect = document.getElementById("exam-course-select");
    const dateInput = document.getElementById("exam-date-input");
    const timeInput = document.getElementById("exam-time-input");
    const notesInput = document.getElementById("exam-notes-input");
    const note = document.getElementById("exam-schedule-note");
    if (!list) return;

    const populateCourses = () => {
      if (!courseSelect) return;
      const catalog = getCourseCatalog();
      const current = courseSelect.value;
      courseSelect.innerHTML = '<option value="">Choose a course</option>' +
        catalog.map((c) => `<option value="${escapeHtml(c.title)}">${escapeHtml(c.title)}</option>`).join("");
      if (current) courseSelect.value = current;
    };

    const renderList = () => {
      const all = getExamSchedule();
      const todayStr = new Date().toISOString().slice(0, 10);
      const upcoming = all.filter((e) => (e.examDate || "") >= todayStr);
      if (badge) badge.textContent = `${upcoming.length} Scheduled`;
      if (!all.length) {
        list.innerHTML = `<p class="form-note">No exams scheduled yet.</p>`;
        return;
      }
      const sorted = [...all].sort((a, b) => new Date(a.examDate || 0) - new Date(b.examDate || 0));
      list.innerHTML = sorted.map((e) => {
        const isPast = (e.examDate || "") < todayStr;
        return `
          <div class="dash-list-item${isPast ? " dash-list-item-past" : ""}">
            <div class="dash-list-item-main">
              <strong>${escapeHtml(e.course || "Untitled course")}</strong>
              <span class="pill">${escapeHtml(e.category || "General")}</span>
              <p class="form-note" style="margin:0.25rem 0 0;">${formatDateLabel(e.examDate)}${e.examTime ? ` · ${escapeHtml(e.examTime)}` : ""}${e.notes ? ` — ${escapeHtml(e.notes)}` : ""}</p>
            </div>
            <button type="button" class="btn btn-secondary dash-remove-btn" data-exam-id="${e.id}">Remove</button>
          </div>
        `;
      }).join("");
    };

    list.innerHTML = `<p class="form-note">Loading upcoming exams…</p>`;
    await Promise.all([coursesReadyPromise, loadExamScheduleCache()]);
    populateCourses();
    renderList();

    if (!examsInitialized) {
      examsInitialized = true;
      form?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const courseTitle = courseSelect?.value;
        const examDate = dateInput?.value;
        if (!courseTitle || !examDate) {
          if (note) { note.textContent = "Choose a course and a date."; note.className = "form-note error"; }
          return;
        }
        const course = getCourseCatalog().find((c) => c.title === courseTitle);
        try {
          await addExamScheduleEntry({
            course: courseTitle,
            category: course?.category || "General",
            examDate,
            examTime: timeInput?.value || "",
            notes: notesInput?.value.trim() || ""
          });
          if (note) { note.textContent = `Exam scheduled for ${courseTitle}.`; note.className = "form-note success"; }
          form.reset();
          renderList();
          showToast(`Exam scheduled: ${courseTitle}`, "success");
          window.refreshAdminNotificationBadge?.();
        } catch (err) {
          console.error("Failed to schedule exam", err);
          if (note) { note.textContent = "Unable to schedule exam."; note.className = "form-note error"; }
        }
      });

      list.addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-exam-id]");
        if (!btn) return;
        const confirmed = window.confirm("Remove this scheduled exam?");
        if (!confirmed) return;
        try {
          await removeExamScheduleEntry(btn.dataset.examId);
          renderList();
          showToast("Exam removed.", "info");
        } catch (err) {
          console.error("Failed to remove exam", err);
        }
      });
    }
  };

  /* ---- Calendar ---- */
  let calendarState = null; // { year, month }
  window.initAdminCalendar = async () => {
    const grid = document.getElementById("calendar-grid");
    const label = document.getElementById("calendar-month-label");
    const monthBadge = document.getElementById("calendar-month-badge");
    const detail = document.getElementById("calendar-day-detail");
    const prevBtn = document.getElementById("calendar-prev");
    const nextBtn = document.getElementById("calendar-next");
    if (!grid) return;

    await loadExamScheduleCache();

    const today = new Date();
    if (!calendarState) {
      calendarState = { year: today.getFullYear(), month: today.getMonth() };
    }

    const examsByDate = () => {
      const map = {};
      getExamSchedule().forEach((e) => {
        if (!e.examDate) return;
        map[e.examDate] = map[e.examDate] || [];
        map[e.examDate].push(e);
      });
      return map;
    };

    const renderCalendar = () => {
      const { year, month } = calendarState;
      const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      if (label) label.textContent = `${monthNames[month]} ${year}`;
      if (monthBadge) monthBadge.textContent = `${monthNames[month]} ${year}`;

      const firstDay = new Date(year, month, 1);
      const startWeekday = firstDay.getDay();
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const map = examsByDate();
      const todayStr = new Date().toISOString().slice(0, 10);

      let cells = "";
      ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].forEach((d) => {
        cells += `<div class="dash-cal-weekday">${d}</div>`;
      });
      for (let i = 0; i < startWeekday; i++) {
        cells += `<div class="dash-cal-cell dash-cal-cell-empty"></div>`;
      }
      for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        const hasExam = Boolean(map[dateStr]?.length);
        const isToday = dateStr === todayStr;
        cells += `
          <button type="button" class="dash-cal-cell${hasExam ? " dash-cal-cell-has-exam" : ""}${isToday ? " dash-cal-cell-today" : ""}" data-date="${dateStr}">
            <span>${day}</span>
            ${hasExam ? '<i class="dash-cal-dot"></i>' : ""}
          </button>
        `;
      }
      grid.innerHTML = cells;

      grid.querySelectorAll("[data-date]").forEach((cell) => {
        cell.addEventListener("click", () => {
          const dateStr = cell.dataset.date;
          const exams = map[dateStr] || [];
          if (!detail) return;
          if (!exams.length) {
            detail.innerHTML = `<p class="form-note">No exams scheduled on ${formatDateLabel(dateStr)}.</p>`;
            return;
          }
          detail.innerHTML = `
            <h4>${formatDateLabel(dateStr)}</h4>
            ${exams.map((e) => `
              <div class="dash-list-item">
                <div class="dash-list-item-main">
                  <strong>${escapeHtml(e.course)}</strong>
                  <span class="pill">${escapeHtml(e.category || "General")}</span>
                  <p class="form-note" style="margin:0.25rem 0 0;">${e.examTime ? escapeHtml(e.examTime) : ""}${e.notes ? ` — ${escapeHtml(e.notes)}` : ""}</p>
                </div>
              </div>
            `).join("")}
          `;
        });
      });
    };

    renderCalendar();

    if (prevBtn && !prevBtn.dataset.bound) {
      prevBtn.dataset.bound = "1";
      prevBtn.addEventListener("click", () => {
        calendarState.month -= 1;
        if (calendarState.month < 0) { calendarState.month = 11; calendarState.year -= 1; }
        renderCalendar();
      });
    }
    if (nextBtn && !nextBtn.dataset.bound) {
      nextBtn.dataset.bound = "1";
      nextBtn.addEventListener("click", () => {
        calendarState.month += 1;
        if (calendarState.month > 11) { calendarState.month = 0; calendarState.year += 1; }
        renderCalendar();
      });
    }
  };

  /* ---- Notifications ---- */
  let notificationsInitialized = false;
  window.refreshAdminNotificationBadge = async () => {
    if (!isAdmin()) return;
    try {
      await loadNotificationsCache();
      const unread = getNotificationRecords().filter((n) => !n.read).length;
      const btn = document.getElementById("admin-notifications-btn");
      if (btn) btn.textContent = unread > 0 ? `🔔 Notifications (${unread})` : "🔔 Notifications";
    } catch {
      // ignore badge refresh errors
    }
  };

  window.initAdminNotifications = async () => {
    const list = document.getElementById("notifications-list");
    const badge = document.getElementById("notifications-count-badge");
    const markAllBtn = document.getElementById("notifications-mark-all");
    const refreshBtn = document.getElementById("notifications-refresh");
    if (!list) return;

    const iconFor = (type) => ({ enrollment: "🎓", certificate: "🏅", exam: "📝" }[type] || "🔔");

    const render = () => {
      const records = getNotificationRecords();
      const unread = records.filter((n) => !n.read).length;
      if (badge) badge.textContent = `${unread} Unread`;
      if (!records.length) {
        list.innerHTML = `<p class="form-note">No notifications yet.</p>`;
        return;
      }
      list.innerHTML = records.map((n) => `
        <div class="dash-list-item${n.read ? "" : " dash-list-item-unread"}">
          <div class="dash-list-item-main">
            <span style="margin-right:0.4rem;">${iconFor(n.type)}</span>
            <span>${escapeHtml(n.message || "")}</span>
            <p class="form-note" style="margin:0.25rem 0 0;">${timeAgo(n.createdAt)}</p>
          </div>
          ${n.read ? "" : `<button type="button" class="btn btn-secondary dash-mark-read-btn" data-notif-read="${n.id}">Mark read</button>`}
        </div>
      `).join("");
      window.refreshAdminNotificationBadge();
    };

    list.innerHTML = `<p class="form-note">Loading notifications…</p>`;
    await loadNotificationsCache();
    render();

    if (!notificationsInitialized) {
      notificationsInitialized = true;
      markAllBtn?.addEventListener("click", async () => {
        await markAllNotificationsRead();
        render();
        showToast("All notifications marked as read.", "success");
      });
      refreshBtn?.addEventListener("click", async () => {
        list.innerHTML = `<p class="form-note">Refreshing…</p>`;
        await loadNotificationsCache();
        render();
      });
      list.addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-notif-read]");
        if (!btn) return;
        await markNotificationRead(btn.dataset.notifRead);
        await loadNotificationsCache();
        render();
      });
    }
  };

  /* ---- Manage Instructors ---- */
  let instructorsInitialized = false;
  window.initAdminInstructors = async () => {
    const list = document.getElementById("instructor-list");
    const badge = document.getElementById("instructor-count-badge");
    const form = document.getElementById("instructor-form");
    const nameInput = document.getElementById("instructor-name");
    const emailInput = document.getElementById("instructor-email");
    const passwordInput = document.getElementById("instructor-password");
    const note = document.getElementById("instructor-note");
    if (!list) return;

    const showNote = (message, type = "success") => {
      if (!note) return;
      note.textContent = message;
      note.className = `form-note ${type}`;
    };

    const render = () => {
      const records = getInstructors();
      if (badge) badge.textContent = `${records.length} Instructor${records.length === 1 ? "" : "s"}`;
      if (!records.length) {
        list.innerHTML = `<p class="form-note">No instructors added yet. Use the form above to create your first instructor account.</p>`;
        return;
      }
      const ownedCourseCounts = getCourseCatalog().reduce((map, c) => {
        if (c.instructorId) map[c.instructorId] = (map[c.instructorId] || 0) + 1;
        return map;
      }, {});
      list.innerHTML = records.map((inst) => `
        <div class="dash-list-item">
          <div class="dash-list-item-main">
            <strong>${escapeHtml(inst.name || "Unnamed instructor")}</strong>
            <span class="pill">${escapeHtml(inst.email || "")}</span>
            <p class="form-note" style="margin:0.25rem 0 0;">${ownedCourseCounts[inst.uid] || 0} course${(ownedCourseCounts[inst.uid] || 0) === 1 ? "" : "s"} published &middot; added ${formatDateLabel(inst.createdAt)}</p>
          </div>
          <button type="button" class="btn btn-secondary dash-remove-btn" data-instructor-uid="${inst.uid}">Remove Access</button>
        </div>
      `).join("");
    };

    list.innerHTML = `<p class="form-note">Loading instructors…</p>`;
    await loadInstructorsCache();
    render();

    if (!instructorsInitialized) {
      instructorsInitialized = true;
      form?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const name = nameInput?.value.trim() || "";
        const email = emailInput?.value.trim().toLowerCase() || "";
        const password = passwordInput?.value || "";
        const submitBtn = document.getElementById("instructor-add");

        if (!name || !email || !password) {
          showNote("Fill in name, email, and password.", "error");
          return;
        }
        if (submitBtn) submitBtn.disabled = true;
        try {
          await createInstructorAccount({ name, email, password });
          showNote(`Instructor account created for ${name}. They can now log in at the Login page.`, "success");
          showToast(`Instructor added: ${name}`, "success");
          form.reset();
          render();
        } catch (err) {
          console.error("Failed to create instructor account", err);
          showNote(describeAuthError(err) !== "Something went wrong. Please try again." ? describeAuthError(err) : (err.message || "Unable to create instructor account."), "error");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });

      list.addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-instructor-uid]");
        if (!btn) return;
        const confirmed = window.confirm("Remove this instructor's portal access? Their existing courses will stay published.");
        if (!confirmed) return;
        try {
          await removeInstructorAccount(btn.dataset.instructorUid);
          render();
          showToast("Instructor access removed.", "info");
        } catch (err) {
          console.error("Failed to remove instructor", err);
          showNote("Unable to remove instructor.", "error");
        }
      });
    }
  };

  // Populate the notification bell badge as soon as the admin panel loads.
  window.refreshAdminNotificationBadge();

  renderOverrides();
  }
}

if (page === "instructor") {
  const auth = getAuth();
  const isLocalPreview = window.location.protocol === "file:" || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";

  if (!isLocalPreview && !auth) {
    window.location.href = "login.html";
  } else if (!isLocalPreview && !isAdminOrInstructor()) {
    window.location.href = "dashboard.html";
  } else {

  // Instructors only ever see/manage courses they created. Admins visiting
  // this page (e.g. to check the instructor experience) see everything.
  const myCourses = () => {
    const all = getCourseCatalog().filter((c) => Boolean(c.id));
    if (isAdmin()) return all;
    return all.filter((c) => c.instructorId === currentUser?.uid);
  };

  /* ---- My Courses ---- */
  window.initInstructorCourses = async () => {
    await (window.dataReadyPromise || Promise.resolve());
    const panel = document.getElementById('instructor-course-list-panel');
    const badge = document.getElementById('instructor-courses-count-badge');
    if (!panel) return;
    const courses = myCourses();
    if (badge) badge.textContent = `${courses.length} Course${courses.length === 1 ? '' : 's'}`;
    if (!courses.length) {
      panel.innerHTML = `<p class="form-note">You haven't published any courses yet. Use "Add Program" to create your first one.</p>`;
      return;
    }
    panel.innerHTML = `<div class="course-grid admin-course-grid">
      ${courses.map((course) => {
        const moduleCount = Array.isArray(course.modules) ? course.modules.length : 0;
        const quizCount = Array.isArray(course.quizQuestions) ? course.quizQuestions.length : (Array.isArray(course.questions) ? course.questions.length : 0);
        const examCount = Array.isArray(course.examQuestions) ? course.examQuestions.length : (Array.isArray(course.questions) ? course.questions.length : 0);

        const modulesHtml = Array.isArray(course.modules) && course.modules.length
          ? `<ul class="course-modules-list">${course.modules.map((m) => `<li><strong>${escapeHtml(m.title || 'Untitled')}</strong><div class="form-note" style="margin:4px 0 0;">${escapeHtml((m.content || '').slice(0,160))}${(m.content||'').length>160? '…':''}</div></li>`).join('')}</ul>`
          : `<p class="ix-empty">No modules uploaded for this course.</p>`;

        const examSource = Array.isArray(course.examQuestions) ? course.examQuestions : (Array.isArray(course.questions) ? course.questions : []);
        const examHtml = examSource && examSource.length
          ? `<ol class="course-exam-list">${examSource.map((q) => `<li>${escapeHtml(typeof q === 'string' ? q : (q.q || q.question || JSON.stringify(q).slice(0,120)))}</li>`).join('')}</ol>`
          : `<p class="ix-empty">No exam questions uploaded for this course.</p>`;

        const quizSource = Array.isArray(course.quizQuestions) ? course.quizQuestions : (Array.isArray(course.questions) ? course.questions : []);
        const quizHtml = quizSource && quizSource.length
          ? `<ol class="course-quiz-list">${quizSource.map((q) => `<li>${escapeHtml(typeof q === 'string' ? q : (q.q || q.question || JSON.stringify(q).slice(0,120)))}</li>`).join('')}</ol>`
          : `<p class="ix-empty">No quiz questions uploaded for this course.</p>`;

        return `
        <article class="course-card admin-course-card" data-module-count="${moduleCount}" data-question-count="${examCount}">
          <div class="course-body">
            <span class="pill">${escapeHtml(course.category || 'General')}</span>
            <h3>${escapeHtml(course.title)}</h3>
            <p>${escapeHtml(course.description || 'No description provided.')}</p>
            <p class="form-note" style="margin:0.4rem 0 0;">🧩 ${moduleCount} module${moduleCount === 1 ? '' : 's'} &nbsp;·&nbsp; 📝 ${examCount} exam question${examCount === 1 ? '' : 's'} &nbsp;·&nbsp; ❓ ${quizCount} quiz question${quizCount === 1 ? '' : 's'}</p>
            <details style="margin-top:0.8rem;">
              <summary style="font-weight:700;">Modules (${moduleCount})</summary>
              ${modulesHtml}
            </details>
            <details style="margin-top:0.6rem;">
              <summary style="font-weight:700;">Quiz Questions (${quizCount})</summary>
              ${quizHtml}
            </details>
            <details style="margin-top:0.6rem;">
              <summary style="font-weight:700;">Exam Questions (${examCount})</summary>
              ${examHtml}
            </details>
          </div>
          <div class="course-actions admin-course-actions">
            <a class="btn btn-secondary" href="course-detail.html?course=${encodeURIComponent(course.title)}&category=${encodeURIComponent(course.category || '')}">Preview</a>
            <a class="btn btn-primary" href="add-course.html?edit=${encodeURIComponent(course.title)}">Edit</a>
            <button type="button" class="btn btn-secondary ix-delete-course-btn" data-course-title="${escapeHtml(course.title)}" style="color:#b42318;border-color:rgba(180,35,24,0.35);">🗑 Delete</button>
          </div>
        </article>
      `;
      }).join('')}
    </div>`;

    // Event delegation so this works no matter how many times the panel
    // re-renders — one listener, attached once per panel element.
    if (!panel.dataset.deleteBound) {
      panel.dataset.deleteBound = '1';
      panel.addEventListener('click', async (e) => {
        const btn = e.target.closest('.ix-delete-course-btn');
        if (!btn) return;
        const title = btn.dataset.courseTitle;
        if (!title) return;
        const confirmed = window.confirm(`Delete "${title}"? This removes the course, its modules, and its exam questions permanently. This can't be undone.`);
        if (!confirmed) return;
        btn.disabled = true;
        btn.textContent = 'Deleting…';
        try {
          await removeSavedCourse(title);
          if (typeof window.showToast === 'function') window.showToast(`Course deleted: ${title}`, 'info');
          window.initInstructorCourses();
        } catch (err) {
          console.error('Failed to delete course', err);
          window.alert('Unable to delete this course right now. Please try again.');
          btn.disabled = false;
          btn.textContent = '🗑 Delete';
        }
      });
    }
  };

  /* ---- Upload Course Materials (own courses only) ---- */
  const courseSelect = document.getElementById('admin-course-select');
  const materialsForm = document.getElementById('materials-form');
  const materialsFileInput = document.getElementById('admin-course-material-file');
  const materialsNote = document.getElementById('materials-note');

  const populateInstructorCourseSelect = () => {
    if (!courseSelect) return;
    const courses = myCourses();
    courseSelect.innerHTML = '<option value="">Choose a course to attach materials to</option>' +
      courses.map((c) => `<option value="${escapeHtml(c.title)}">${escapeHtml(c.title)}</option>`).join('');
  };
  populateInstructorCourseSelect();

  materialsForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!courseSelect || !materialsFileInput) return;
    const courseTitle = (courseSelect.value || '').trim();
    const file = materialsFileInput.files && materialsFileInput.files[0];
    if (!courseTitle) {
      if (materialsNote) { materialsNote.textContent = 'Select one of your courses.'; materialsNote.className = 'form-note error'; }
      return;
    }
    if (!file) {
      if (materialsNote) { materialsNote.textContent = 'Choose a PDF file to upload.'; materialsNote.className = 'form-note error'; }
      return;
    }
    // Guard against tampering with the <select> to target a course this
    // instructor doesn't own.
    const targetCourse = myCourses().find((c) => c.title === courseTitle);
    if (!isAdmin() && !targetCourse) {
      if (materialsNote) { materialsNote.textContent = 'You can only attach materials to your own courses.'; materialsNote.className = 'form-note error'; }
      return;
    }

    try {
      let parsedCourseData = null;
      try {
        parsedCourseData = await parseCoursePdfIntoCourseData({ file });
      } catch (parseError) {
        console.warn('PDF parsing failed for instructor upload:', parseError);
      }

      const fileName = `${courseTitle.replace(/[^a-z0-9]/gi, '_')}_${Date.now()}.pdf`;
      const storageRef = ref(storage, `course-materials/${fileName}`);
      await uploadBytes(storageRef, file);
      const downloadUrl = await getDownloadURL(storageRef);

      const courseUpdates = { materialsUrl: downloadUrl };
      if (parsedCourseData?.modules?.length) courseUpdates.modules = parsedCourseData.modules;
      if (parsedCourseData?.questions?.length) courseUpdates.questions = parsedCourseData.questions;

      await updateSavedCourse(courseTitle, courseUpdates);

      if (materialsNote) {
        materialsNote.textContent = parsedCourseData && (parsedCourseData.modules.length || parsedCourseData.questions.length)
          ? 'PDF uploaded, parsed, and attached to your course.'
          : 'PDF uploaded and attached to your course.';
        materialsNote.className = 'form-note success';
      }
      await loadCoursesCache();
      populateInstructorCourseSelect();
      showToast(`Materials attached: ${courseTitle}`, 'success');
    } catch (err) {
      console.error('Failed to upload course PDF', err);
      if (materialsNote) { materialsNote.textContent = 'Upload failed. See console for details.'; materialsNote.className = 'form-note error'; }
    }
    materialsFileInput.value = '';
  });

  /* ---- Schedule Exam (own courses only) ---- */
  let instructorExamsInitialized = false;
  window.initInstructorExams = async () => {
    const list = document.getElementById("upcoming-exams-list");
    const badge = document.getElementById("exams-count-badge");
    const form = document.getElementById("exam-schedule-form");
    const examCourseSelect = document.getElementById("exam-course-select");
    const dateInput = document.getElementById("exam-date-input");
    const timeInput = document.getElementById("exam-time-input");
    const notesInput = document.getElementById("exam-notes-input");
    const note = document.getElementById("exam-schedule-note");
    if (!list) return;

    const formatDateLabel = (isoOrDateStr) => {
      if (!isoOrDateStr) return "—";
      const d = new Date(isoOrDateStr);
      if (isNaN(d.getTime())) return String(isoOrDateStr);
      return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
    };

    const populateCourses = () => {
      if (!examCourseSelect) return;
      const courses = myCourses();
      const current = examCourseSelect.value;
      examCourseSelect.innerHTML = '<option value="">Choose one of your courses</option>' +
        courses.map((c) => `<option value="${escapeHtml(c.title)}">${escapeHtml(c.title)}</option>`).join("");
      if (current) examCourseSelect.value = current;
    };

    const myExams = () => {
      const all = getExamSchedule();
      if (isAdmin()) return all;
      const ownTitles = new Set(myCourses().map((c) => c.title));
      return all.filter((e) => e.instructorId === currentUser?.uid || ownTitles.has(e.course));
    };

    const renderList = () => {
      const all = myExams();
      const todayStr = new Date().toISOString().slice(0, 10);
      const upcoming = all.filter((e) => (e.examDate || "") >= todayStr);
      if (badge) badge.textContent = `${upcoming.length} Scheduled`;
      if (!all.length) {
        list.innerHTML = `<p class="form-note">No exams scheduled yet.</p>`;
        return;
      }
      const sorted = [...all].sort((a, b) => new Date(a.examDate || 0) - new Date(b.examDate || 0));
      list.innerHTML = sorted.map((e) => {
        const isPast = (e.examDate || "") < todayStr;
        return `
          <div class="dash-list-item${isPast ? " dash-list-item-past" : ""}">
            <div class="dash-list-item-main">
              <strong>${escapeHtml(e.course || "Untitled course")}</strong>
              <span class="pill">${escapeHtml(e.category || "General")}</span>
              <p class="form-note" style="margin:0.25rem 0 0;">${formatDateLabel(e.examDate)}${e.examTime ? ` · ${escapeHtml(e.examTime)}` : ""}${e.notes ? ` — ${escapeHtml(e.notes)}` : ""}</p>
            </div>
            <button type="button" class="btn btn-secondary dash-remove-btn" data-exam-id="${e.id}">Remove</button>
          </div>
        `;
      }).join("");
    };

    list.innerHTML = `<p class="form-note">Loading upcoming exams…</p>`;
    await Promise.all([coursesReadyPromise, loadExamScheduleCache()]);
    populateCourses();
    renderList();

    if (!instructorExamsInitialized) {
      instructorExamsInitialized = true;
      form?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const courseTitle = examCourseSelect?.value;
        const examDate = dateInput?.value;
        if (!courseTitle || !examDate) {
          if (note) { note.textContent = "Choose a course and a date."; note.className = "form-note error"; }
          return;
        }
        const course = myCourses().find((c) => c.title === courseTitle);
        if (!isAdmin() && !course) {
          if (note) { note.textContent = "You can only schedule exams for your own courses."; note.className = "form-note error"; }
          return;
        }
        try {
          await addExamScheduleEntry({
            course: courseTitle,
            category: course?.category || "General",
            examDate,
            examTime: timeInput?.value || "",
            notes: notesInput?.value.trim() || "",
            instructorId: currentUser?.uid || null
          });
          if (note) { note.textContent = `Exam scheduled for ${courseTitle}.`; note.className = "form-note success"; }
          form.reset();
          renderList();
          showToast(`Exam scheduled: ${courseTitle}`, "success");
        } catch (err) {
          console.error("Failed to schedule exam", err);
          if (note) { note.textContent = "Unable to schedule exam."; note.className = "form-note error"; }
        }
      });

      list.addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-exam-id]");
        if (!btn) return;
        const confirmed = window.confirm("Remove this scheduled exam?");
        if (!confirmed) return;
        try {
          await removeExamScheduleEntry(btn.dataset.examId);
          renderList();
          showToast("Exam removed.", "info");
        } catch (err) {
          console.error("Failed to remove exam", err);
        }
      });
    }
  };

  }
}

if (page === "add-course") {
  const courseForm = document.getElementById("course-builder-form");
  const titleInput = document.getElementById("course-title");
  const categoryInput = document.getElementById("course-category");
  const descriptionInput = document.getElementById("course-description");
  const imageInput = document.getElementById("course-image");
  const readFileAsDataUrl = (file) => new Promise((resolve, reject) => {
    if (!file) {
      resolve("");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result?.toString() || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  const levelInput = document.getElementById("course-level");
  const accessRuleInput = document.getElementById("course-access-rule");
  const accessFreeBtn = document.getElementById("course-access-free-btn");
  const accessPaidBtn = document.getElementById("course-access-paid-btn");
  const setAccessRule = (rule) => {
    const value = rule === "paid" ? "paid" : "free";
    if (accessRuleInput) accessRuleInput.value = value;
    accessFreeBtn?.classList.toggle("is-active", value === "free");
    accessPaidBtn?.classList.toggle("is-active", value === "paid");
  };
  accessFreeBtn?.addEventListener("click", () => setAccessRule("free"));
  accessPaidBtn?.addEventListener("click", () => setAccessRule("paid"));
  const questionBuilder = document.getElementById("question-builder");
  const examQuestionBuilder = document.getElementById("exam-question-builder");
  const moduleBuilder = document.getElementById("module-builder");
  const addQuestionBtn = document.getElementById("add-question-btn");
  const addExamQuestionBtn = document.getElementById("add-exam-question-btn");
  const courseNote = document.getElementById("course-builder-note");
  const modulePdfInput = document.getElementById("module-pdf-file");
  const quizPdfInput = document.getElementById("quiz-pdf-file");
  const examPdfInput = document.getElementById("exam-pdf-file");

  if (!isAuthenticated()) {
    window.location.href = "login.html";
  }

  if (!isAdminOrInstructor()) {
    window.location.href = "dashboard.html";
  }

  // Instructors may only edit their own courses. If an instructor lands on
  // this page with ?edit=<title> for a course they don't own, bounce them
  // back to their portal instead of letting the form silently overwrite it.
  if (isInstructor()) {
    const editKeyGuard = new URLSearchParams(window.location.search).get('edit');
    if (editKeyGuard) {
      const existingCourse = typeof findSavedCourse === 'function' ? findSavedCourse(editKeyGuard) : null;
      if (existingCourse && existingCourse.instructorId && existingCourse.instructorId !== currentUser?.uid) {
        window.location.href = "instructor.html";
      }
    }
  }

  const buildQuestionCard = (index, question = {}) => {
    const questionText = question.q || "";
    const options = question.options || ["", "", "", ""];
    const answer = Number.isFinite(question.answer) ? question.answer : (Number.isFinite(question.correct) ? question.correct : 0);
    return `
      <div class="question-card">
        <div class="question-card-header">
          <h3 class="question-card-title">Question ${index}</h3>
          <button type="button" class="remove-card-btn">Remove</button>
        </div>
        <div class="form-row">
          <label>Question ${index}</label>
          <input type="text" class="course-question-text" placeholder="Enter a question" value="${questionText.replace(/"/g, '&quot;')}" />
        </div>
        <div class="form-row">
          <label>Options</label>
          <div class="question-options">
            <input type="text" class="course-question-option" placeholder="Option 1" value="${(options[0] || '').replace(/"/g, '&quot;')}" />
            <input type="text" class="course-question-option" placeholder="Option 2" value="${(options[1] || '').replace(/"/g, '&quot;')}" />
            <input type="text" class="course-question-option" placeholder="Option 3" value="${(options[2] || '').replace(/"/g, '&quot;')}" />
            <input type="text" class="course-question-option" placeholder="Option 4" value="${(options[3] || '').replace(/"/g, '&quot;')}" />
          </div>
        </div>
        <div class="form-row">
          <label>Correct answer index</label>
          <input type="number" class="course-question-answer" min="0" max="3" value="${answer}" />
        </div>
      </div>
    `;
  };

  const buildModuleCard = (index, module = {}) => {
    const title = module.title || `Module ${index}`;
    const content = module.content || "";
    return `
      <div class="module-card">
        <div class="module-card-header">
          <h3 class="module-card-title">${title}</h3>
          <button type="button" class="remove-card-btn">Remove</button>
        </div>
        <div class="form-row">
          <label>Module title</label>
          <input type="text" class="course-module-title" placeholder="Enter module title" value="${title.replace(/"/g, '&quot;')}" />
        </div>
        <div class="form-row">
          <label>Module content</label>
          <textarea class="course-module-content" rows="5" placeholder="Enter module content">${content.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</textarea>
        </div>
      </div>
    `;
  };

  const getModuleData = () => {
    return Array.from(moduleBuilder.querySelectorAll('.module-card')).map((card, index) => {
      return {
        title: card.querySelector('.course-module-title')?.value.trim() || `Module ${index + 1}`,
        content: card.querySelector('.course-module-content')?.value.trim() || ""
      };
    });
  };

  const getQuizQuestionData = () => {
    return Array.from(questionBuilder?.querySelectorAll('.question-card') || []).map((card, index) => {
      const questionText = card.querySelector('.course-question-text')?.value.trim() || `Question ${index + 1}`;
      const options = Array.from(card.querySelectorAll('.course-question-option')).map((option) => option.value.trim()).filter(Boolean);
      const answer = parseInt(card.querySelector('.course-question-answer')?.value, 10);

      while (options.length < 4) {
        options.push("Option placeholder");
      }

      return {
        q: questionText,
        options,
        answer: Number.isFinite(answer) ? Math.min(Math.max(answer, 0), options.length - 1) : 0
      };
    });
  };

  const getExamQuestionData = () => {
    return Array.from(examQuestionBuilder?.querySelectorAll('.question-card') || []).map((card, index) => {
      const questionText = card.querySelector('.course-question-text')?.value.trim() || `Question ${index + 1}`;
      const options = Array.from(card.querySelectorAll('.course-question-option')).map((option) => option.value.trim()).filter(Boolean);
      const answer = parseInt(card.querySelector('.course-question-answer')?.value, 10);

      while (options.length < 4) {
        options.push("Option placeholder");
      }

      return {
        q: questionText,
        options,
        answer: Number.isFinite(answer) ? Math.min(Math.max(answer, 0), options.length - 1) : 0
      };
    });
  };


  const addModuleCard = (module = {}) => {
    const moduleCount = moduleBuilder.querySelectorAll('.module-card').length + 1;
    moduleBuilder.insertAdjacentHTML('beforeend', buildModuleCard(moduleCount, module));
  };

  const bindModuleRemoval = () => {
    moduleBuilder.querySelectorAll('.remove-card-btn').forEach((button) => {
      button.removeEventListener('click', handleRemoveCard);
      button.addEventListener('click', handleRemoveCard);
    });
  };

  const bindQuestionRemoval = (container) => {
    container?.querySelectorAll('.remove-card-btn').forEach((button) => {
      button.removeEventListener('click', handleRemoveCard);
      button.addEventListener('click', handleRemoveCard);
    });
  };

  const handleRemoveCard = (event) => {
    const card = event.target.closest('.module-card, .question-card');
    if (card) card.remove();
    updateCardHeaders();
  };

  const updateCardHeaders = () => {
    moduleBuilder.querySelectorAll('.module-card').forEach((card, index) => {
      const title = card.querySelector('.module-card-title');
      if (title) title.textContent = `Module ${index + 1}`;
    });
    questionBuilder?.querySelectorAll('.question-card').forEach((card, index) => {
      const title = card.querySelector('.question-card-title');
      if (title) title.textContent = `Question ${index + 1}`;
    });
    examQuestionBuilder?.querySelectorAll('.question-card').forEach((card, index) => {
      const title = card.querySelector('.question-card-title');
      if (title) title.textContent = `Question ${index + 1}`;
    });
  };

  const populateModules = (modules = []) => {
    moduleBuilder.innerHTML = '';
    if (!modules.length) {
      addModuleCard();
    } else {
      modules.forEach((module, idx) => addModuleCard(module));
    }
    bindModuleRemoval();
  };

  const populateCategoryOptions = (selectValue) => {
    if (!categoryInput) return;
    const previousValue = selectValue || categoryInput.value;
    // Start with categories defined in BHF_COURSES plus any saved categories
    const defaultCats = Array.from(new Set((BHF_COURSES || []).map((c) => c.category).filter(Boolean)));
    const savedCats = getSavedCategories().map((c) => c.name).filter(Boolean);
    const merged = Array.from(new Set([...defaultCats, ...savedCats]));
    // Always keep the course's own current category selectable, even if it
    // isn't (yet, or anymore) in the default/saved lists above — otherwise
    // editing a course whose category momentarily isn't in this merged list
    // would silently drop it and fall back to "Custom Programs" on save.
    if (previousValue && !merged.includes(previousValue)) {
      merged.push(previousValue);
    }
    categoryInput.innerHTML = merged.map((cat) => `<option>${cat}</option>`).join('');
    if (previousValue) {
      categoryInput.value = previousValue;
    }
  };

  // Populate category select with current categories
  populateCategoryOptions();

  // Let admins add a brand-new category right from the course form,
  // instead of having to go back to the Admin page first.
  const addCategoryBtn = document.getElementById('course-add-category-btn');
  const categoryNote = document.getElementById('course-category-note');

  const showCourseCategoryNote = (message, type = 'success') => {
    if (!categoryNote) return;
    categoryNote.textContent = message;
    categoryNote.className = `form-note ${type === 'success' ? 'success' : 'error'}`;
  };

  if (addCategoryBtn) {
    addCategoryBtn.addEventListener('click', async () => {
      const name = window.prompt('New category name:');
      if (name === null) return; // user cancelled
      const trimmed = name.trim();
      if (!trimmed) {
        showCourseCategoryNote('Enter a category name.', 'error');
        return;
      }
      addCategoryBtn.disabled = true;
      try {
        await addSavedCategory(trimmed);
        await loadCategoriesCache();
        populateCategoryOptions(trimmed);
        showCourseCategoryNote(`Category added: ${trimmed}`, 'success');
        showToast(`Category saved: ${trimmed}`, 'success');
      } catch (err) {
        console.error('Failed to add category', err);
        showCourseCategoryNote('Unable to add category. Please try again.', 'error');
      } finally {
        addCategoryBtn.disabled = false;
      }
    });
  }

  // Removing a category only makes sense (and is only permitted by the
  // Firestore rules) for admins, and only for categories that were
  // actually added through "Add Category" — the built-in categories
  // (Hospitality Management, Accounting & Finance, etc.) come from the
  // hard-coded BHF_COURSES catalog, not the "categories" collection, so
  // there's nothing in Firestore to delete for those and removing them
  // here would just desync the dropdown from the courses that use them.
  const removeCategoryBtn = document.getElementById('course-remove-category-btn');
  if (removeCategoryBtn) {
    if (!isAdmin()) {
      // Instructors can add categories but the Firestore rules only let
      // admins delete them, so don't show a button that would just fail.
      removeCategoryBtn.style.display = 'none';
    } else {
      removeCategoryBtn.addEventListener('click', async () => {
        const selected = categoryInput?.value || '';
        if (!selected) {
          showCourseCategoryNote('Select a category to remove first.', 'error');
          return;
        }
        const isBuiltIn = (BHF_COURSES || []).some((c) => c.category === selected);
        const isSaved = getSavedCategories().some((c) => (c.name || '').trim().toLowerCase() === selected.trim().toLowerCase());
        if (isBuiltIn && !isSaved) {
          showCourseCategoryNote(`"${selected}" is a built-in category and can't be removed.`, 'error');
          return;
        }
        const coursesUsingIt = getCourseCatalog().filter((c) => c.category === selected).length;
        const confirmMsg = coursesUsingIt
          ? `${coursesUsingIt} course(s) currently use "${selected}". Remove this category anyway? Those courses will keep showing "${selected}" until reassigned.`
          : `Remove category "${selected}"?`;
        if (!window.confirm(confirmMsg)) return;

        removeCategoryBtn.disabled = true;
        try {
          await removeSavedCategory(selected);
          await loadCategoriesCache();
          populateCategoryOptions();
          showCourseCategoryNote(`Category removed: ${selected}`, 'success');
          showToast(`Category removed: ${selected}`, 'success');
        } catch (err) {
          console.error('Failed to remove category', err);
          showCourseCategoryNote('Unable to remove category. Please try again.', 'error');
        } finally {
          removeCategoryBtn.disabled = false;
        }
      });
    }
  }

  const populateQuestions = (questions = []) => {
    questionBuilder.innerHTML = '';
    if (!questions.length) {
      questionBuilder.insertAdjacentHTML('beforeend', buildQuestionCard(1));
    } else {
      questions.forEach((question, idx) => questionBuilder.insertAdjacentHTML('beforeend', buildQuestionCard(idx + 1, question)));
    }
    bindQuestionRemoval(questionBuilder);
  };

  const populateExamQuestions = (questions = []) => {
    examQuestionBuilder.innerHTML = '';
    if (!questions.length) {
      examQuestionBuilder.insertAdjacentHTML('beforeend', buildQuestionCard(1));
    } else {
      questions.forEach((question, idx) => examQuestionBuilder.insertAdjacentHTML('beforeend', buildQuestionCard(idx + 1, question)));
    }
    bindQuestionRemoval(examQuestionBuilder);
  };

  const normalizeImportedQuizQuestion = (item) => {
    if (typeof item === 'string') {
      return { q: item, options: ['Option 1', 'Option 2', 'Option 3', 'Option 4'], answer: 0 };
    }
    const questionText = item?.q || item?.question || item?.prompt || item?.text || '';
    const options = Array.isArray(item?.options) ? item.options.filter((option) => typeof option === 'string' && option.trim()) : [];
    const answer = Number.isFinite(item?.answer) ? item.answer : (Number.isFinite(item?.correct) ? item.correct : 0);
    return {
      q: questionText,
      options: options.length ? options : ['Option 1', 'Option 2', 'Option 3', 'Option 4'],
      answer: Number.isFinite(answer) ? Math.min(Math.max(answer, 0), Math.max(options.length - 1, 0)) : 0
    };
  };

  const handlePdfImport = async ({ file, target }) => {
    if (!file) return;
    const loweredName = (file.name || '').toLowerCase();
    if (loweredName.endsWith('.json')) {
      try {
        const text = await file.text();
        const parsedJson = JSON.parse(text);
        const importedQuestions = Array.isArray(parsedJson)
          ? parsedJson.map(normalizeImportedQuizQuestion)
          : (Array.isArray(parsedJson?.questions) ? parsedJson.questions.map(normalizeImportedQuizQuestion) : []);
        if (importedQuestions.length) {
          populateQuestions(importedQuestions);
          setFormNote(courseNote, 'Quiz JSON imported successfully.', 'success');
          return;
        }
      } catch (error) {
        console.error('Failed to import quiz JSON', error);
        setFormNote(courseNote, 'Unable to parse the selected quiz JSON file.', 'error');
        return;
      }
    }
    if (loweredName.endsWith('.txt')) {
      try {
        const text = await file.text();
        const importedQuestions = text
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => ({ q: line, options: ['True', 'False'], answer: 0 }));
        if (importedQuestions.length) {
          populateQuestions(importedQuestions);
          setFormNote(courseNote, 'Quiz text imported successfully.', 'success');
          return;
        }
      } catch (error) {
        console.error('Failed to import quiz text', error);
        setFormNote(courseNote, 'Unable to parse the selected quiz text file.', 'error');
        return;
      }
    }
    try {
      const parsedCourseData = await parseCoursePdfIntoCourseData({ file });
      if (target === 'module' && parsedCourseData?.modules?.length) {
        populateModules(parsedCourseData.modules);
        setFormNote(courseNote, 'Module PDF imported successfully.', 'success');
      }
      if (target === 'quiz' && parsedCourseData?.questions?.length) {
        populateQuestions(parsedCourseData.questions);
        setFormNote(courseNote, 'Quiz file imported successfully.', 'success');
      }
      if (target === 'exam' && parsedCourseData?.questions?.length) {
        populateExamQuestions(parsedCourseData.questions);
        setFormNote(courseNote, 'Exam file imported successfully.', 'success');
      }
      if (target === 'module' && parsedCourseData?.questions?.length && !parsedCourseData?.modules?.length) {
        populateQuestions(parsedCourseData.questions);
        setFormNote(courseNote, 'Exam content was found in the PDF and added to the form.', 'success');
      }
      if ((target === 'exam' || target === 'quiz') && parsedCourseData?.modules?.length && !parsedCourseData?.questions?.length) {
        populateModules(parsedCourseData.modules);
        setFormNote(courseNote, 'Module content was found in the PDF and added to the form.', 'success');
      }
      if (!parsedCourseData?.modules?.length && !parsedCourseData?.questions?.length) {
        setFormNote(courseNote, 'No course, module, or quiz content could be detected in that file.', 'error');
      }
    } catch (error) {
      console.error('Failed to import quiz content', error);
      setFormNote(courseNote, 'Unable to import the selected file. Please try another quiz file.', 'error');
    }
  };

  modulePdfInput?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await handlePdfImport({ file, target: 'module' });
  });

  quizPdfInput?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await handlePdfImport({ file, target: 'quiz' });
  });

  examPdfInput?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await handlePdfImport({ file, target: 'exam' });
  });
  questionBuilder.hidden = false;
  examQuestionBuilder.hidden = false;

  const addModuleBtn = document.getElementById('add-module-btn');
  if (addModuleBtn) {
    addModuleBtn.addEventListener('click', () => {
      addModuleCard();
      bindModuleRemoval();
      updateCardHeaders();
    });
  }

  if (addQuestionBtn) {
    addQuestionBtn.addEventListener('click', () => {
      const questionCount = questionBuilder.querySelectorAll('.question-card').length + 1;
      questionBuilder.insertAdjacentHTML('beforeend', buildQuestionCard(questionCount));
      bindQuestionRemoval(questionBuilder);
      updateCardHeaders();
    });
  }

  if (addExamQuestionBtn) {
    addExamQuestionBtn.addEventListener('click', () => {
      const questionCount = examQuestionBuilder.querySelectorAll('.question-card').length + 1;
      examQuestionBuilder.insertAdjacentHTML('beforeend', buildQuestionCard(questionCount));
      bindQuestionRemoval(examQuestionBuilder);
      updateCardHeaders();
    });
  }

  const loadEditableCourse = async () => {
    await (window.dataReadyPromise || Promise.resolve());
    const editKey = new URLSearchParams(window.location.search).get('edit');
    if (!editKey) return;

    // Try to load the course from the merged catalog (defaults + saved overrides).
    // This allows editing built-in courses (defined in BHF_COURSES) even if they
    // haven't been saved to Firestore yet — an override document will be created
    // when the admin saves the edited course.
    const allCourses = getCourseCatalog();
    const savedCourse = allCourses.find((c) => normalizeCourseTitle(c.title) === normalizeCourseTitle(editKey));
    if (!savedCourse) return;

    titleInput.value = savedCourse.title || '';
    // Refresh the dropdown's options now that categoriesCache has fully
    // loaded (dataReadyPromise resolved above) — otherwise this course's
    // real category might not exist as an <option> yet, the assignment
    // below would silently no-op, and re-saving would fall back to
    // "Custom Programs" instead of keeping the course's actual category.
    populateCategoryOptions(savedCourse.category);
    categoryInput.value = savedCourse.category || '';
    // Accept either `description` or legacy `desc` from defaults
    descriptionInput.value = savedCourse.description || savedCourse.desc || '';
    if (levelInput) levelInput.value = savedCourse.level || 'Intermediate';
    // Infer the correct Free/Paid toggle state when loading a course for
    // editing. Previously this defaulted to "free" any time accessRule
    // wasn't explicitly "paid" — which silently flipped level-based paid
    // courses (Intermediate/Advanced with no accessRule field yet) to
    // free the moment someone opened and re-saved them, breaking payment
    // gating. Now it falls back to the same free/paid inference used by
    // courseRequiresPayment()/getCourseAccessRule() everywhere else in
    // the app, so a paid course stays paid unless someone deliberately
    // switches the toggle.
    const inferredAccessRule = (savedCourse.accessRule === 'paid' || savedCourse.accessRule === 'free')
      ? savedCourse.accessRule
      : ((savedCourse.level || 'Intermediate').toLowerCase() === 'beginner' ? 'free' : 'paid');
    setAccessRule(inferredAccessRule);
    imageInput.value = savedCourse.img || savedCourse.image || '';
    // Note: materials-URL editing lives on a different admin page, not here —
    // this field was removed from add-course.html but a stray reference to it
    // remained, throwing a ReferenceError that aborted the rest of this
    // function (including populating modules/quiz/exam) whenever the page
    // loaded in edit mode (?edit=...).

    if (savedCourse.modules && savedCourse.modules.length) {
      populateModules(savedCourse.modules);
    } else {
      // No auto-generated filler modules — start blank so it's obvious
      // nothing has actually been written for this course yet.
      populateModules([]);
    }

    if (savedCourse.quizQuestions && savedCourse.quizQuestions.length) {
      populateQuestions(savedCourse.quizQuestions);
    } else if (savedCourse.questions && savedCourse.questions.length) {
      populateQuestions(savedCourse.questions);
    } else {
      populateQuestions([]);
    }

    if (savedCourse.examQuestions && savedCourse.examQuestions.length) {
      populateExamQuestions(savedCourse.examQuestions);
    } else if (savedCourse.questions && savedCourse.questions.length) {
      populateExamQuestions(savedCourse.questions);
    } else {
      populateExamQuestions([]);
    }
  };

  if (typeof loadEditableCourse === 'function') {
    loadEditableCourse().then(() => {
      const focusParam = new URLSearchParams(window.location.search).get('focus');
      if (focusParam === 'modules') {
        const moduleHeader = document.querySelector('.module-builder-header');
        if (moduleHeader) {
          const banner = document.createElement('p');
          banner.className = 'form-note success';
          banner.textContent = 'Editing Modules and Exam questions for this course. Scroll down to update them, then click Publish Course.';
          moduleHeader.parentElement?.insertBefore(banner, moduleHeader);
          moduleHeader.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    });
  }

  courseForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!titleInput) return;

    const title = titleInput.value.trim();
    const category = categoryInput?.value?.trim() || '';
    const description = descriptionInput?.value.trim() || 'No description provided for this course yet.';
    const image = imageInput?.value.trim() || 'images/training.svg';
    // Validate admin-provided image URLs (accept http(s) and data URLs).
    if (image && !isValidImageUrl(image)) {
      setFormNote(courseNote, 'Please enter a valid image URL (http, https, or data).', 'error');
      return;
    }
    const level = levelInput?.value || 'Intermediate';
    const examEnabled = true;

    if (!title) {
      setFormNote(courseNote, 'Enter a course title before saving.', 'error');
      return;
    }

    if (!category || !category.trim()) {
      setFormNote(courseNote, 'Select a category before publishing.', 'error');
      return;
    }

    // Require every module card to actually have a title and content —
    // getModuleData() below fills in placeholder titles like "Module 1"
    // for blank cards, which would otherwise let an empty module through.
    const moduleCardsCheck = Array.from(moduleBuilder?.querySelectorAll('.module-card') || []);
    const hasIncompleteModule = moduleCardsCheck.length === 0 || moduleCardsCheck.some((card) => {
      const moduleTitle = card.querySelector('.course-module-title')?.value.trim() || '';
      const moduleContent = card.querySelector('.course-module-content')?.value.trim() || '';
      return !moduleTitle || !moduleContent;
    });
    if (hasIncompleteModule) {
      setFormNote(courseNote, 'Add at least one module with a title and content before publishing.', 'error');
      return;
    }

    // Same idea for quiz questions: require question text plus at least
    // two real (non-blank) answer options, rather than letting a blank
    // card through with auto-filled "Option placeholder" text.
    const quizCardsCheck = Array.from(questionBuilder?.querySelectorAll('.question-card') || []);
    const hasIncompleteQuiz = quizCardsCheck.length === 0 || quizCardsCheck.some((card) => {
      const questionText = card.querySelector('.course-question-text')?.value.trim() || '';
      const filledOptions = Array.from(card.querySelectorAll('.course-question-option'))
        .map((option) => option.value.trim())
        .filter(Boolean);
      return !questionText || filledOptions.length < 2;
    });
    if (hasIncompleteQuiz) {
      setFormNote(courseNote, 'Add at least one quiz question with text and at least two answer options before publishing.', 'error');
      return;
    }

    // And the exam question builder.
    const examCardsCheck = Array.from(examQuestionBuilder?.querySelectorAll('.question-card') || []);
    const hasIncompleteExam = examCardsCheck.length === 0 || examCardsCheck.some((card) => {
      const questionText = card.querySelector('.course-question-text')?.value.trim() || '';
      const filledOptions = Array.from(card.querySelectorAll('.course-question-option'))
        .map((option) => option.value.trim())
        .filter(Boolean);
      return !questionText || filledOptions.length < 2;
    });
    if (hasIncompleteExam) {
      setFormNote(courseNote, 'Add at least one exam question with text and at least two answer options before publishing.', 'error');
      return;
    }

    const editKeyForOwner = new URLSearchParams(window.location.search).get('edit');
    const existingForOwner = editKeyForOwner && typeof findSavedCourse === 'function' ? findSavedCourse(editKeyForOwner) : null;
    
    // Preserve the original owner on edit; tag new courses created by an
    // instructor with their uid so they only ever see/manage their own work.
    // Admins can optionally take ownership by not including instructorId/Name
    let instructorId = existingForOwner?.instructorId;
    let instructorName = existingForOwner?.instructorName;
    
    if (!isAdmin()) {
      // Instructors: always set their own ID on new courses
      if (!instructorId && isInstructor()) {
        instructorId = currentUser?.uid;
        instructorName = currentUser?.name;
      }
    }
    // For admins editing instructor courses: instructorId stays (preserve ownership)
    // Admins who want to take ownership should clear the instructorId field manually

    const quizQuestions = getQuizQuestionData();
    const examQuestions = getExamQuestionData();

    const course = {
      title,
      category,
      description,
      img: image,
      examEnabled,
      modules: getModuleData(),
      quizQuestions,
      examQuestions,
      questions: examEnabled ? examQuestions : [],
      level,
      duration: '4 Weeks',
      accessRule: accessRuleInput?.value === 'paid' ? 'paid' : 'free',
      active: true,
      // Firestore's addDoc/updateDoc throws if a field's value is the
      // literal `undefined` (as opposed to the field being absent
      // entirely) — e.g. "Unsupported field value: undefined". Admin
      // accounts (as opposed to instructors) legitimately have no
      // instructorId/instructorName, so those used to be set to
      // `undefined` here and silently broke every course save for admins,
      // surfacing only as the generic "Unable to save the course" catch
      // below. Only include these keys at all when there's a real value.
      ...(instructorId ? { instructorId } : {}),
      ...(instructorName ? { instructorName } : {})
    };

    try {
      const editKey = new URLSearchParams(window.location.search).get('edit');
      if (editKey) {
        // Try to update an existing Firestore record. If none exists yet (editing
        // a built-in default course), create a new saved override document instead.
        const updated = await updateSavedCourse(editKey, course);
        if (updated) {
          setFormNote(courseNote, `Course "${title}" has been updated successfully.`, 'success');
          showToast(`Updated course: ${title}`, 'success');
        } else {
          await addSavedCourse(course);
          setFormNote(courseNote, `Course "${title}" has been saved as an override.`, 'success');
          showToast(`Saved course override: ${title}`, 'success');
        }
      } else {
        await addSavedCourse(course);
        setFormNote(courseNote, `Course "${title}" has been saved successfully.`, 'success');
        showToast(`Saved course: ${title}`, 'success');
      }

      window.setTimeout(() => {
        window.location.href = isInstructor() ? 'instructor.html' : 'manage-courses.html';
      }, 900);
    } catch (error) {
      console.error('Failed to save course to Firestore', error);
      const detail = error?.message ? ` (${error.message})` : '';
      setFormNote(courseNote, `Unable to save the course. Please try again.${detail}`, 'error');
    }
  });
}

if (page === "manage-courses") {
  const auth = getAuth();
  if (!auth) {
    window.location.href = "login.html";
  } else if (!isAdmin()) {
    window.location.href = "dashboard.html";
  }

  const adminCourseList = document.getElementById('admin-course-list');
  const categorySelect = document.getElementById('manage-category-select');
  const focusMode = new URLSearchParams(window.location.search).get('focus') === 'modules';
  const publishedOnlyMode = new URLSearchParams(window.location.search).get('view') === 'published';
  let selectedCategory = '';

  const populateManageCategoryOptions = () => {
    if (!categorySelect) return;
    const defaultCats = Array.from(new Set((BHF_COURSES || []).map((c) => c.category).filter(Boolean)));
    const savedCats = getSavedCategories().map((c) => c.name).filter(Boolean);
    const merged = Array.from(new Set([...defaultCats, ...savedCats]));
    categorySelect.innerHTML = `<option value="">All categories</option>` +
      merged.map((cat) => `<option value="${cat}">${cat}</option>`).join('');
  };

  const renderManageCourses = async () => {
    await (window.dataReadyPromise || Promise.resolve());
    if (!adminCourseList) return;
    
    // Use the same approach as programs page: use mergeCoursesWithSaved
    // which combines BHF_COURSES with saved courses and filters actives
    const all = typeof mergeCoursesWithSaved === 'function' 
      ? mergeCoursesWithSaved(
          typeof BHF_COURSES !== "undefined" && Array.isArray(BHF_COURSES)
            ? BHF_COURSES.map((course) => ({
                title: course.title,
                description: course.description || course.desc || "Professional certification course for continued learning.",
                level: course.level || "Intermediate",
                duration: course.duration || "4 Weeks",
                category: course.category || "General",
                img: course.img || course.image
              }))
            : []
        )
      : getSavedCourses();
    
    // Show ALL courses by default (both built-in and saved)
    // Only filter to published when explicitly requested
    const scoped = publishedOnlyMode ? all.filter((course) => Boolean(course.id)) : all;
    const filtered = selectedCategory
      ? scoped.filter((course) => (course.category || 'General') === selectedCategory)
      : scoped;

    const heading = focusMode ? 'Edit Modules and Exam' : (publishedOnlyMode ? 'My Published Courses' : 'All Courses');

    if (!filtered.length) {
      adminCourseList.innerHTML = `
        <h2>${heading}</h2>
        <p class="form-note">${selectedCategory ? `No courses found in "${selectedCategory}" yet.` : (publishedOnlyMode ? "You haven't published any courses yet. Use Add Program to publish one." : 'No courses found yet.')}</p>
      `;
      return;
    }

    adminCourseList.innerHTML = `
      <h2>${heading}</h2>
      <div class="course-grid admin-course-grid">
        ${filtered
          .map((course) => {
            const activeLabel = course.active ? 'Active' : 'Inactive';
            const buttonText = course.active ? 'Disable' : 'Activate';
            const editLabel = focusMode ? 'Edit Modules &amp; Exam' : 'Edit';
            const editHref = focusMode
              ? `add-course.html?edit=${encodeURIComponent(course.title)}&focus=modules`
              : `add-course.html?edit=${encodeURIComponent(course.title)}`;
            // Toggle/Delete act on Firestore records; built-in default courses
            // that haven't been saved yet don't have an `id`, so hide those
            // two actions for them (editing one will create a saved copy).
            const manageActions = course.id
              ? `
                <button class="btn btn-secondary" type="button" data-action="toggle-active" data-title="${course.title}">${buttonText}</button>
                <button class="btn btn-secondary" type="button" data-action="delete-course" data-title="${course.title}">Delete</button>
              `
              : `<span class="pill">Built-in default</span>`;
            return `
              <article class="course-card admin-course-card">
                <div class="course-body">
                  <span class="pill">${course.category || 'General'}</span>
                  ${course.instructorId ? `<span class="pill" style="background:#eef2ff;color:#3730a3;">👤 ${escapeHtml(course.instructorName || 'Instructor')}</span>` : ''}
                  <h3>${course.title}</h3>
                  <p>${course.description || 'No description provided.'}</p>
                  <div class="course-meta">
                    <span class="pill">${course.level || 'Intermediate'}</span>
                    <span class="pill">${course.duration || '4 Weeks'}</span>
                    <span class="pill ${course.active ? 'pill-active' : 'pill-inactive'}">${activeLabel}</span>
                  </div>
                </div>
                <div class="course-actions admin-course-actions">
                  <a class="btn btn-secondary" href="course-detail.html?course=${encodeURIComponent(course.title)}&category=${encodeURIComponent(course.category)}">Preview</a>
                  <a class="btn btn-primary" href="${editHref}">${editLabel}</a>
                  ${manageActions}
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;
  };

  categorySelect?.addEventListener('change', () => {
    selectedCategory = categorySelect.value;
    renderManageCourses().catch((err) => console.error('Failed to render manage courses', err));
  });

  adminCourseList?.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const action = button.dataset.action;
    const title = button.dataset.title;
    if (!action || !title) return;

    button.disabled = true;

    if (action === 'toggle-active') {
      const course = findSavedCourse(title);
      if (!course) { button.disabled = false; return; }
      const wasActive = course.active;
      await updateSavedCourse(title, { active: !wasActive });
      showToast(`${course.title} is now ${wasActive ? 'disabled' : 'active'}.`, 'success');
      renderManageCourses().catch((err) => console.error('Failed to render manage courses', err));
    }

    if (action === 'delete-course') {
      const confirmed = window.confirm(`Delete the course "${title}" from the catalog?`);
      if (!confirmed) { button.disabled = false; return; }
      await removeSavedCourse(title);
      showToast(`Course deleted: ${title}`, 'info');
      renderManageCourses().catch((err) => console.error('Failed to render manage courses', err));
    }
  });

  populateManageCategoryOptions();
  renderManageCourses().catch((err) => console.error('Failed to render manage courses', err));
}

// Initialize programs page if on programs.html
if (page === "programs") {
  // Wait a moment for DOM to settle, then initialize programs page functions
  const initializePrograms = async () => {
    try {
      await (window.dataReadyPromise || Promise.resolve());
      // NOTE: window.renderDepartments() used to be called here too, but
      // that's the OLD hardcoded 4-category version defined inline in
      // programs.html (Hospitality Management / Information Technology /
      // Business & Management / Professional Skills only — no Accounting
      // & Finance, and no admin/instructor-added categories). This block
      // runs via a microtask/DOMContentLoaded AFTER renderProgramsOverview()
      // above already built the correct, live "#departments" cards from
      // BHF_COURSES + Firestore categories, so calling the old function
      // here was silently overwriting the correct list with the stale
      // one — which is why newly published categories never appeared on
      // this page even though they saved successfully. Removed.
      if (typeof window.bindCourseModalActions === 'function') window.bindCourseModalActions();
      if (typeof window.renderCourses === 'function') window.renderCourses();
      if (typeof window.initModal === 'function') window.initModal();
    } catch (e) {
      console.error('Failed to initialize programs page:', e);
    }
  };
  
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializePrograms);
  } else {
    // DOM is already loaded, call immediately but in a microtask to ensure inline script has executed
    Promise.resolve().then(initializePrograms);
  }
}
}/* ==========================================================================
   BHF Certification Academy - Main Script
   ========================================================================== */

// ... (Your original script content starts here) ...
// I will include the logic to append the new functionality at the end.

/* [Original Code Snippet - First 500 lines for context] */

// ... (Rest of your 5700+ lines of code) ...

/* ==========================================================================
   NEW: ADMIN DASHBOARD INSTRUCTOR ACTIONS
   ========================================================================== */

if (document.body.dataset.page === "admin-dashboard") {
  const initAdminDashboardActions = async () => {
    const btnAddInstructor = document.getElementById("btn-add-instructor");
    const instructorModal = document.getElementById("instructor-modal");
    const closeInstructorModal = document.getElementById("close-instructor-modal");
    const cancelInstructor = document.getElementById("cancel-instructor");
    const addInstructorForm = document.getElementById("add-instructor-form");

    if (!btnAddInstructor || !instructorModal) return;

    const openModal = () => {
      instructorModal.style.display = "flex";
      document.body.style.overflow = "hidden";
    };

    const closeModal = () => {
      instructorModal.style.display = "none";
      document.body.style.overflow = "auto";
      if (addInstructorForm) addInstructorForm.reset();
    };

    btnAddInstructor.addEventListener("click", openModal);
    if (closeInstructorModal) closeInstructorModal.addEventListener("click", closeModal);
    if (cancelInstructor) cancelInstructor.addEventListener("click", closeModal);

    window.addEventListener("click", (e) => {
      if (e.target === instructorModal) closeModal();
    });

    if (addInstructorForm) {
      addInstructorForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        
        const submitBtn = addInstructorForm.querySelector('button[type="submit"]');
        const name = document.getElementById("instructor-name")?.value.trim();
        const email = document.getElementById("instructor-email")?.value.trim().toLowerCase();
        const specialization = document.getElementById("instructor-specialization")?.value.trim();
        const isActive = document.getElementById("instructor-status")?.value === "true";

        if (!name || !email) {
          alert("Please provide at least a name and email.");
          return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = "Creating Account...";

        try {
          const tempPassword = "BHF" + Math.random().toString(36).slice(-8);

          // Call your existing global function
          if (typeof createInstructorAccount === "function") {
            const uid = await createInstructorAccount({
              name,
              email,
              password: tempPassword
            });

            // Update specialization and extra fields if needed
            if (specialization) {
              await updateDoc(doc(db, "instructors", uid), {
                specialization: specialization,
                active: isActive
              });
            }

            alert(`Instructor account created successfully!\n\nName: ${name}\nEmail: ${email}\nTemp Password: ${tempPassword}\n\nPlease share this password with the instructor.`);
            
            window.location.reload(); 
          } else {
            throw new Error("createInstructorAccount function not found in script.js");
          }

          closeModal();
        } catch (error) {
          console.error("Error creating instructor:", error);
          alert("Error: " + error.message);
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = "Save Instructor";
        }
      });
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAdminDashboardActions);
  } else {
    initAdminDashboardActions();
  }
}