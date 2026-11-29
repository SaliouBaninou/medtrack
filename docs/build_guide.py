"""Génère le guide d'utilisation de MedTrack (PDF).

Usage : python docs/build_guide.py docs/Guide-MedTrack.pdf
Prérequis : pip install reportlab ; polices Noto Sans dans /usr/share/fonts/noto/.
"""
import sys
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    BaseDocTemplate, Frame, KeepTogether, NextPageTemplate, PageBreak, PageTemplate, Paragraph, Spacer, Table, TableStyle,
)

OUT = sys.argv[1]
F = "/usr/share/fonts/noto/"
pdfmetrics.registerFont(TTFont("Noto", F + "NotoSans-Regular.ttf"))
pdfmetrics.registerFont(TTFont("Noto-Bold", F + "NotoSans-Bold.ttf"))
pdfmetrics.registerFont(TTFont("Noto-Italic", F + "NotoSans-Italic.ttf"))
pdfmetrics.registerFontFamily("Noto", normal="Noto", bold="Noto-Bold", italic="Noto-Italic", boldItalic="Noto-Bold")

TEAL = colors.HexColor("#0a7a6a")
TEAL_DARK = colors.HexColor("#075a51")
TEAL_SOFT = colors.HexColor("#e2f3ec")
INK = colors.HexColor("#13302a")
MUTED = colors.HexColor("#5a7068")
AMBER_SOFT = colors.HexColor("#fff3e0")
AMBER = colors.HexColor("#8a5a10")
LINE = colors.HexColor("#d5e2dc")

body = ParagraphStyle("body", fontName="Noto", fontSize=10, leading=14.5, textColor=INK, spaceAfter=5)
small = ParagraphStyle("small", parent=body, fontSize=8.5, leading=12, textColor=MUTED)
h1 = ParagraphStyle("h1", keepWithNext=1, fontName="Noto-Bold", fontSize=19, leading=24, textColor=TEAL_DARK, spaceBefore=4, spaceAfter=10)
h2 = ParagraphStyle("h2", keepWithNext=1, fontName="Noto-Bold", fontSize=13, leading=17, textColor=INK, spaceBefore=12, spaceAfter=5)
h3 = ParagraphStyle("h3", keepWithNext=1, fontName="Noto-Bold", fontSize=10.5, leading=14, textColor=TEAL_DARK, spaceBefore=8, spaceAfter=3)
bullet = ParagraphStyle("bullet", parent=body, leftIndent=14, bulletIndent=3, spaceAfter=2.5)
cell = ParagraphStyle("cell", parent=body, fontSize=9, leading=12.5, spaceAfter=0)
cellb = ParagraphStyle("cellb", parent=cell, fontName="Noto-Bold")
cellh = ParagraphStyle("cellh", parent=cell, fontName="Noto-Bold", textColor=colors.white)
toc = ParagraphStyle("toc", parent=body, fontSize=10.5, leading=17, spaceAfter=0)

story = []
P = lambda text, style=body: story.append(Paragraph(text, style))
H1 = lambda text: story.append(Paragraph(text, h1))
H2 = lambda text: story.append(Paragraph(text, h2))
H3 = lambda text: story.append(Paragraph(text, h3))
def B(*items):
    for item in items:
        story.append(Paragraph(item, bullet, bulletText="•"))
def STEPS(*items):
    for i, item in enumerate(items, 1):
        story.append(Paragraph(item, bullet, bulletText=f"{i}."))

def box(text, tone="teal", title=None):
    bg, border = (TEAL_SOFT, TEAL) if tone == "teal" else (AMBER_SOFT, AMBER)
    content = []
    if title:
        content.append(Paragraph(f"<b>{title}</b>", ParagraphStyle("bt", parent=cell, textColor=border, spaceAfter=3)))
    content.append(Paragraph(text, cell))
    t = Table([[content]], colWidths=[170 * mm])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), bg), ("LINEBEFORE", (0, 0), (0, -1), 3, border),
        ("LEFTPADDING", (0, 0), (-1, -1), 10), ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
    ]))
    story.append(Spacer(1, 4)); story.append(t); story.append(Spacer(1, 6))

def table(header, rows, widths):
    data = [[Paragraph(h, cellh) for h in header]] + [[Paragraph(c, cellb if j == 0 else cell) for j, c in enumerate(r)] for r in rows]
    t = Table(data, colWidths=[w * mm for w in widths], repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), TEAL), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f4f8f6")]),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE),
        ("LEFTPADDING", (0, 0), (-1, -1), 6), ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    story.append(Spacer(1, 3)); story.append(t); story.append(Spacer(1, 8))

# ---------------- Couverture ----------------
def cover(canvas, doc):
    canvas.saveState()
    w, h = A4
    canvas.setFillColor(TEAL_DARK); canvas.rect(0, 0, w, h, fill=1, stroke=0)
    canvas.setFillColor(TEAL); canvas.rect(0, h * 0.36, w, h * 0.64, fill=1, stroke=0)
    canvas.setFillColor(colors.white)
    canvas.setFont("Noto-Bold", 44); canvas.drawString(25 * mm, h - 95 * mm, "MedTrack")
    canvas.setFont("Noto", 20); canvas.drawString(25 * mm, h - 110 * mm, "Guide d’utilisation")
    canvas.setFont("Noto", 12.5)
    for i, line in enumerate(["Suivi des personnes vivant avec le VIH :", "dossier médical, traitements, observance et alertes,", "pour l’équipe soignante et pour le patient."]):
        canvas.drawString(25 * mm, h - 130 * mm - i * 7 * mm, line)
    canvas.setFillColor(colors.HexColor("#cfe9e1")); canvas.setFont("Noto", 10.5)
    canvas.drawString(25 * mm, 40 * mm, "Espace web : médecins, stagiaires, psychologues, administrateurs")
    canvas.drawString(25 * mm, 33 * mm, "Application mobile : patients")
    canvas.drawString(25 * mm, 22 * mm, "Version de novembre 2026")
    canvas.restoreState()

def page(canvas, doc):
    canvas.saveState()
    w, h = A4
    canvas.setStrokeColor(LINE); canvas.setLineWidth(0.6); canvas.line(20 * mm, h - 15 * mm, w - 20 * mm, h - 15 * mm)
    canvas.setFont("Noto-Bold", 8.5); canvas.setFillColor(TEAL_DARK); canvas.drawString(20 * mm, h - 12 * mm, "MedTrack")
    canvas.setFont("Noto", 8.5); canvas.setFillColor(MUTED); canvas.drawRightString(w - 20 * mm, h - 12 * mm, "Guide d’utilisation")
    canvas.drawCentredString(w / 2, 10 * mm, f"{doc.page - 1}")
    canvas.restoreState()

doc = BaseDocTemplate(OUT, pagesize=A4, title="MedTrack — Guide d’utilisation", author="MedTrack", subject="Guide d’utilisation de MedTrack",
                      leftMargin=20 * mm, rightMargin=20 * mm, topMargin=22 * mm, bottomMargin=18 * mm)
frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id="f")
doc.addPageTemplates([PageTemplate(id="cover", frames=[frame], onPage=cover), PageTemplate(id="page", frames=[frame], onPage=page)])
story.append(NextPageTemplate("page")); story.append(PageBreak())

# ---------------- Sommaire ----------------
H1("Sommaire")
for line in ["1. À quoi sert MedTrack", "2. Les rôles et ce que chacun peut faire", "3. Mise en route : établissements, comptes et patients",
             "4. L’espace médecin", "5. Ordonnances et contrôle de sécurité", "6. Interactions médicamenteuses et base documentaire",
             "7. Les alertes", "8. Stagiaires et psychologues", "9. Administrateurs", "10. L’application mobile du patient",
             "11. L’assistant d’IA (facultatif)", "12. Confidentialité, consentements et traçabilité", "13. À savoir avant la mise en service"]:
    P(line, toc)
story.append(PageBreak())

# ---------------- 1 ----------------
H1("1. À quoi sert MedTrack")
P("MedTrack aide un établissement de santé à suivre les personnes vivant avec le VIH. Il réunit au même endroit le dossier médical, "
  "les ordonnances, les prises de médicaments déclarées par le patient, les examens de biologie et les rendez-vous, et il prévient "
  "l’équipe soignante quand quelque chose demande son attention : doses manquées, charge virale élevée, interaction médicamenteuse, rendez-vous manqué…")
H2("Trois parties qui travaillent ensemble")
table(["Partie", "Pour qui", "Rôle"], [
    ["Espace web", "Médecins, stagiaires, psychologues, administrateurs", "Dossier médical, ordonnances, rendez-vous, alertes, statistiques, gestion des comptes."],
    ["Application mobile", "Patients", "Rappels de prise, réponse « pris / pas pris », traitement en cours, dossier simplifié, effets indésirables, consentements."],
    ["Serveur", "—", "Enregistre les données, vérifie les droits d’accès, calcule les alertes et garde le journal d’audit."],
], [32, 50, 88])
H2("Les principes")
B("<b>L’outil aide, le médecin décide.</b> Aucune règle ne modifie un traitement toute seule : les alertes et contrôles informent, le médecin tranche.",
  "<b>Chacun ne voit que ce qui le concerne.</b> Un soignant ne voit que les patients de son établissement qui lui sont confiés ; le patient ne voit que son propre dossier.",
  "<b>Rien n’est effacé en silence.</b> Une erreur se corrige avec un motif ; l’ancienne valeur reste dans l’historique.",
  "<b>Tout accès sensible est tracé</b> dans un journal d’audit consultable par les administrateurs.",
  "<b>Aucune donnée inventée.</b> Ce que l’application ne sait pas est affiché comme « non renseigné ».")

# ---------------- 2 ----------------
H1("2. Les rôles et ce que chacun peut faire")
table(["Rôle", "Espace", "Peut faire", "Ne peut pas faire"], [
    ["Superadmin", "Web /admin", "Créer les établissements et leurs administrateurs ; voir tous les établissements ; désigner les référents pharmacovigilance ; valider la base documentaire.", "Soigner un patient ou écrire dans un dossier médical."],
    ["Administrateur d’établissement", "Web /admin", "Créer les comptes des médecins, stagiaires et psychologues de son établissement ; suspendre ou réactiver un compte patient ; consulter le journal d’audit et les statistiques.", "Modifier ou supprimer un dossier patient."],
    ["Médecin", "Web /medecin", "Enregistrer et suivre ses patients ; tenir le dossier ; prescrire ; gérer les rendez-vous ; affecter des stagiaires ; relier un psychologue ; changer le statut de suivi.", "Écrire les notes de suivi psychologique (il les lit seulement)."],
    ["Stagiaire", "Web /stagiaire", "Consulter, en lecture, le dossier des patients que son médecin lui a affectés.", "Prescrire ou modifier le dossier."],
    ["Psychologue", "Web /psychologue", "Écrire les notes de suivi psychologique des patients qui lui sont reliés ; lire le reste du dossier ; gérer ses rendez-vous.", "Prescrire ou modifier le dossier médical."],
    ["Patient", "Application mobile", "Voir son traitement et ses rappels ; répondre à chaque prise ; signaler un effet indésirable ; déclarer d’autres prises ; gérer ses consentements ; exporter ses données.", "Voir son diagnostic VIH, ses infections opportunistes ou les notes du psychologue (réservés à l’équipe soignante)."],
], [30, 25, 65, 50])
box("Un médecin peut aussi être <b>référent pharmacovigilance</b> (désigné par le superadmin) : il saisit, importe et valide les interactions médicamenteuses. "
    "La personne qui saisit une information ne peut pas la valider elle-même : une seconde personne doit le faire (double contrôle).", title="Rôle particulier")

# ---------------- 3 ----------------
H1("3. Mise en route")
H2("Étape 1 — Créer l’établissement")
P("Le superadmin crée l’établissement (menu <b>Établissements</b>), puis son ou ses administrateurs. Chaque administrateur reçoit un e-mail pour choisir son mot de passe.")
H2("Étape 2 — Créer les comptes de l’équipe")
P("L’administrateur crée les comptes des <b>médecins</b>, <b>stagiaires</b> et <b>psychologues</b> de son établissement (menus du même nom). Chaque personne reçoit une invitation par e-mail.")
H2("Étape 3 — Inscrire les patients")
P("Deux façons de faire, au choix du médecin :")
table(["Méthode", "Comment", "Quand l’utiliser"], [
    ["Le médecin enregistre le patient", "Menu <b>Patients</b> puis <b>Enregistrer un patient</b>. Le médecin lit le texte de consentement au patient et coche son accord. L’e-mail est facultatif.", "Patient sans smartphone, ou première consultation. Avec un e-mail, le patient reçoit une invitation pour utiliser l’application ; sans e-mail, le dossier existe sans accès à l’application (activable plus tard)."],
    ["Le patient s’inscrit lui-même", "Le médecin génère un <b>code d’association</b> (« Inviter un patient ») ; le patient crée son compte dans l’application, saisit le code et accepte le consentement.", "Patient qui a déjà l’application ou un compte."],
], [38, 70, 62])
P("Chaque patient reçoit automatiquement un <b>code MedTrack</b> unique et définitif (par exemple <b>MT-000042</b>). L’établissement peut aussi saisir son propre "
  "<b>numéro de dossier</b>, unique dans l’établissement.")

# ---------------- 4 ----------------
H1("4. L’espace médecin")
H2("Tableau de bord")
P("La page d’accueil résume la file active : patients suivis, alertes ouvertes, rendez-vous du jour, ordonnances en brouillon et patients "
  "pouvant être <b>perdus de vue</b>. Les patients sortis du suivi (transférés, arrêt, décédés) ne sont pas comptés dans la file active.")
H2("Le dossier médical")
P("Depuis <b>Patients</b>, ouvrez un dossier. Ses onglets sont regroupés en quatre familles :")
table(["Famille", "Onglets", "Contenu"], [
    ["Synthèse", "Vue d’ensemble, Chronologie", "Statut de suivi et code MedTrack, résumé du diagnostic VIH, des infections, de la ligne ARV, de la biologie et de l’observance ; chronologie de tous les événements."],
    ["VIH", "Diagnostic VIH, Infections opportunistes, Biologie VIH, Observance, Ordonnances", "Diagnostic (présumé ou confirmé, type, tests, stade OMS), infections opportunistes, charges virales et CD4, observance des prises, ordonnances et lignes de traitement ARV."],
    ["Dossier clinique", "Consultations, Diagnostics, Antécédents, Allergies, Constantes, Prises en plus", "Comptes rendus de consultation, diagnostics, antécédents, allergies, mesures (poids, tension…), plantes et automédication déclarées."],
    ["Suivi", "Rendez-vous, Suivi psychologique, Documents", "Rendez-vous du patient, notes du psychologue (lecture seule pour le médecin), documents."],
], [27, 50, 93])
H3("Corriger une erreur")
P("Une information enregistrée n’est jamais supprimée. Pour la corriger, utilisez <b>Corriger</b> et indiquez un motif : la nouvelle valeur s’affiche, "
  "l’ancienne reste visible dans l’historique. Une saisie faite par erreur est <b>retirée</b> (avec motif), pas effacée.")
H2("Statut de suivi")
P("Dans la Vue d’ensemble, le médecin traitant indique le statut du patient, avec une date et un motif :")
table(["Statut", "Effet"], [
    ["Suivi actif", "Fonctionnement normal."],
    ["Perdu de vue", "Le traitement continue (le patient peut revenir à tout moment). MedTrack le <b>suggère</b> quand un rendez-vous est manqué depuis plus de 28 jours sans contact (définition OMS) ; c’est le médecin qui décide."],
    ["Transféré, Arrêt du suivi", "Les prises et rendez-vous futurs sont arrêtés, les alertes ouvertes sont résolues. Réversible."],
    ["Décédé", "Comme ci-dessus, et l’accès à l’application est suspendu. Ne s’annule que par une correction avec motif."],
], [40, 130])
H2("Rendez-vous, stagiaires, psychologue")
B("<b>Rendez-vous</b> : agenda par jour et par semaine ; un rendez-vous peut être honoré, manqué ou annulé. Un rendez-vous manqué crée une alerte.",
  "<b>Stagiaires</b> : le médecin affecte un stagiaire à un patient ; l’affectation peut être arrêtée à tout moment.",
  "<b>Psychologue</b> : le médecin relie le patient à un psychologue de l’établissement ; seul ce psychologue écrit les notes de suivi psychologique.")

# ---------------- 5 ----------------
H1("5. Ordonnances et contrôle de sécurité")
H2("Le cycle d’une ordonnance")
STEPS("<b>Brouillon</b> — le médecin traitant prépare l’ordonnance : médicaments, dose, horaires (chaque jour, certains jours, ou tous les N jours), consignes. "
      "Un brouillon n’est pas visible du patient et ne crée aucun rappel.",
      "<b>Vérification</b> — au moment de valider, MedTrack contrôle l’ordonnance (voir ci-dessous).",
      "<b>Validation</b> — l’ordonnance reçoit un numéro (<b>ORD-AAAA-NNNNNN</b>), la date et le nom du médecin. Les rappels de prise sont créés dans l’application du patient.",
      "<b>Suivi</b> — l’ordonnance peut être mise en pause, reprise ou arrêtée (avec motif).",
      "<b>Renouvellement</b> — crée un brouillon prérempli ; à sa validation, l’ancienne ordonnance se termine automatiquement à la date de début de la nouvelle.")
P("<b>Impression</b> : une page A4 prête à imprimer, avec le code MedTrack du patient, le diagnostic associé et la ligne ARV.")
H2("Le contrôle de sécurité")
P("Avant chaque validation, MedTrack compare l’ordonnance aux traitements en cours, aux allergies et aux caractéristiques du patient :")
table(["Ce qui est vérifié", "Exemple"], [
    ["Interactions entre médicaments", "Une substance avec une autre, ou avec toute une classe (« rifampicine × inhibiteurs de protéase »)."],
    ["Doublons", "Deux médicaments contenant la même substance."],
    ["Allergies", "Une substance à laquelle le patient est allergique (confirmée ou suspectée)."],
    ["Contre-indications", "Selon l’âge, le sexe ou une tuberculose active, quand la base les décrit."],
    ["Précautions d’emploi", "Affichées pour information, sans bloquer."],
], [55, 115])
box("Une alerte grave (contre-indication, association déconseillée, allergie) ne bloque pas le médecin, mais il doit <b>cocher chaque alerte</b> "
    "et écrire une <b>justification</b> (10 caractères au moins). Elle est conservée avec l’ordonnance. Une information de la base encore « en attente de revue » "
    "est signalée comme telle.", title="Le médecin garde la décision")

# ---------------- 6 ----------------
H1("6. Interactions et base documentaire")
P("Les interactions, contre-indications et précautions viennent d’une base documentaire tenue par l’établissement (menu <b>Substances et interactions</b>). "
  "MedTrack n’invente aucune donnée : la base est remplie par des professionnels, à partir de sources fiables.")
B("<b>Saisie ou import</b> : un référent ou le superadmin ajoute une interaction, ou importe un fichier CSV (séparateur « ; » ou « , », libellés en français acceptés). "
  "Le fichier est d’abord vérifié ; les erreurs sont listées avec leur numéro de ligne et l’import se fait en entier ou pas du tout.",
  "<b>Double contrôle</b> : chaque entrée arrive « à vérifier ». Une autre personne que l’auteur la valide ou la rejette. Toute correction (avec motif) la remet « à vérifier ».",
  "<b>Réanalyse</b> : quand une interaction est ajoutée ou validée, ou qu’une allergie est déclarée, MedTrack réanalyse les traitements en cours de tous les patients et prévient le médecin si besoin.")

# ---------------- 7 ----------------
H1("7. Les alertes")
P("Les alertes apparaissent sur le tableau de bord et dans le dossier. Le médecin peut les <b>prendre en compte</b> puis les <b>résoudre</b> ; certaines se lèvent toutes seules quand la situation s’améliore.")
table(["Alerte", "Quand elle apparaît"], [
    ["Doses manquées d’affilée", "3 prises manquées ou non prises de suite."],
    ["Observance faible", "Moins de 80 % des prises effectuées sur 7 jours (grave sous 50 %), dès 6 prises évaluables. Se lève au-dessus de 85 %."],
    ["Effet indésirable", "Le patient signale un effet indésirable depuis l’application (gravité selon sa déclaration)."],
    ["Interaction", "Un traitement en cours ou une prise déclarée interagit avec un autre, après ajout d’une information dans la base."],
    ["Échec virologique", "Charge virale au-dessus de 1 000 copies/mL (deux mesures consécutives : suspicion d’échec)."],
    ["CD4 bas", "CD4 à 199/µL ou moins : rechercher les infections opportunistes."],
    ["Rendez-vous manqué", "Un rendez-vous n’a pas été honoré."],
], [45, 125])
P("Ces seuils sont les valeurs par défaut ; ils doivent être validés par l’équipe médicale.", small)

# ---------------- 8 ----------------
H1("8. Stagiaires et psychologues")
H2("Stagiaire")
P("Le stagiaire voit la liste des patients qui lui sont affectés et consulte leur dossier en lecture seule : il peut préparer une consultation, mais pas prescrire ni modifier.")
H2("Psychologue")
B("Voit les patients qui lui sont reliés et lit leur dossier médical.",
  "Est <b>le seul à écrire</b> les notes de suivi psychologique ; le médecin traitant les lit. Le patient ne les voit pas (il voit seulement le nom de son psychologue).",
  "Gère ses propres rendez-vous.")

# ---------------- 9 ----------------
H1("9. Administrateurs")
B("<b>Comptes de l’équipe</b> : création des médecins, stagiaires et psychologues de l’établissement.",
  "<b>Patients</b> : l’administrateur peut seulement <b>suspendre ou réactiver</b> un compte patient de son établissement ; il ne voit ni ne modifie le dossier médical.",
  "<b>Journal d’audit</b> : qui a consulté ou modifié quoi, quand, avec succès ou refus d’accès. Filtrable par patient et par action.",
  "<b>Statistiques</b> : file active, observance, biologie, rétention, lignes de traitement. Calculées sur les patients suivis ; les indicateurs de rétention portant sur moins de 5 patients sont masqués pour protéger l’anonymat.",
  "<b>Superadmin</b> : établissements et leurs administrateurs, référents pharmacovigilance, catalogue de médicaments.")

# ---------------- 10 ----------------
H1("10. L’application mobile du patient")
P("L’application a cinq onglets : <b>Accueil</b>, <b>Traitement</b>, <b>Dossier</b>, <b>Allergies</b> et <b>Profil</b>.")
table(["Écran", "Ce que le patient y fait"], [
    ["Accueil", "Voit les prises du jour, son observance récente et les rappels à venir."],
    ["Rappel et prise", "Une minute avant, une notification prévient le patient ; à l’heure prévue, l’alarme sonne. En touchant la notification (ou directement si l’application est ouverte), l’écran d’alarme s’affiche : <b>glisser à droite</b> enregistre la prise, <b>glisser à gauche</b> ouvre le choix du motif de non-prise (oubli, effet indésirable, plus de médicament…). Le rappel peut être reporté de 10 minutes, 3 fois au plus. Une prise faite plus de 30 minutes après l’heure compte comme « en retard »."],
    ["Traitement", "Voit ses médicaments en cours, leur dose et leurs horaires, et les prises des 7 prochains jours. Raccourcis : « Effet indésirable » et « Je prends en plus »."],
    ["Effet indésirable", "Décrit ce qu’il ressent, sa gravité et le médicament concerné ; le médecin est prévenu par une alerte."],
    ["Je prends en plus", "Déclare des plantes, de l’automédication ou d’autres médicaments ; MedTrack vérifie les interactions avec son traitement."],
    ["Dossier", "Voit son code MedTrack, son équipe soignante (médecin, psychologue), ses consultations, diagnostics, antécédents et constantes."],
    ["Allergies", "Voit ses allergies enregistrées."],
    ["Profil", "Identité, notifications, fuseau horaire, consentements, export de ses données, suppression du compte."],
], [35, 135])
box("Le diagnostic VIH, les infections opportunistes et les notes du psychologue sont <b>réservés à l’équipe soignante</b> et ne s’affichent pas dans l’application du patient.", title="Ce que le patient ne voit pas")
P("<b>Sans connexion</b>, l’application affiche la dernière copie enregistrée sur le téléphone ; les réponses aux prises sont envoyées dès le retour du réseau.")

# ---------------- 11 ----------------
H1("11. L’assistant d’IA (facultatif)")
P("MedTrack peut utiliser un assistant d’IA installé sur le serveur de l’établissement. Il est réservé à l’équipe soignante et sert à deux choses :")
B("<b>Synthèse du dossier</b> (Vue d’ensemble) : un résumé pour préparer une consultation et la liste des données absentes.",
  "<b>Explication des alertes de sécurité</b> d’une ordonnance (bouton « Expliquer avec l’IA »).")
P("L’assistant ne fonctionne que si le patient a donné son accord (consentement « Assistant d’IA de l’équipe soignante »). Il ne reçoit ni nom, ni contact, ni code, "
  "ni date exacte. Il ne décide rien et ne modifie rien : ses textes portent la mention « Générée par IA — à vérifier » et ne sont pas enregistrés dans le dossier. "
  "Tant qu’il n’est pas installé, les boutons sont simplement masqués.")

# ---------------- 12 ----------------
H1("12. Confidentialité, consentements et traçabilité")
H2("Les consentements du patient")
table(["Consentement", "Obligatoire ?", "Effet"], [
    ["Suivi médical", "Oui", "Permet d’enregistrer et de consulter ses données de santé pour son suivi. Il ne se retire qu’en supprimant le compte."],
    ["Études anonymisées", "Non", "Utilisation de ses données, rendues anonymes, dans des études sur l’observance. Révocable à tout moment depuis le Profil."],
    ["Assistant d’IA", "Non", "Autorise l’équipe soignante à utiliser l’assistant d’IA pour son dossier. Révocable à tout moment."],
], [38, 25, 107])
P("Chaque accord ou retrait est daté et conservé avec la version du texte. Quand le texte change, le patient le relit et confirme au prochain lancement.")
H2("Les droits du patient")
B("<b>Exporter ses données</b> : le Profil génère un fichier contenant tout son dossier.",
  "<b>Supprimer son compte</b> : le profil est anonymisé, les traitements sont arrêtés et toutes les sessions fermées.")
H2("La traçabilité")
P("Chaque consultation de dossier, chaque modification et chaque accès refusé sont inscrits dans le journal d’audit, avec l’auteur, la date et le motif. "
  "Les corrections conservent l’ancienne valeur.")

# ---------------- 13 ----------------
start13 = len(story)
H1("13. À savoir avant la mise en service")
box("Le catalogue de médicaments et d’interactions actuellement en base est <b>fictif</b> (signalé par un bandeau « Catalogue de démonstration »). "
    "Il doit être remplacé par des données issues de sources fiables, saisies et validées par au moins deux personnes (double contrôle), puis le catalogue fictif retiré.", tone="amber", title="Catalogue de démonstration")
B("Désigner au moins deux référents pharmacovigilance (ou le superadmin et un référent).",
  "Faire valider par l’équipe médicale les seuils d’alerte (observance, charge virale, CD4).",
  "Installer l’assistant d’IA seulement si l’établissement le souhaite (serveur avec 8 Go de mémoire), et vérifier le cadre légal de traitement des données de santé.",
  "Tester chaque parcours avec un compte de chaque rôle avant d’accueillir de vrais patients.")

story[start13:] = [KeepTogether(story[start13:])]
doc.build(story)
print("ok", OUT)
