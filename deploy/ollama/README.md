# Assistant d'IA de MedTrack (auto-hébergé)

L'assistant explique les constats du contrôle de sécurité des ordonnances et résume le dossier pour l'équipe soignante.
Il tourne **sur le serveur de MedTrack** (Ollama, logiciel libre et gratuit) : aucune donnée n'est envoyée à un service extérieur.
Le backend refuse toute adresse publique dans `AI_BASE_URL`.

## Installation sur le serveur

Avec Docker :

```sh
docker compose -f deploy/ollama/docker-compose.yml up -d
docker compose -f deploy/ollama/docker-compose.yml exec ollama ollama pull qwen2.5:3b
```

Sans Docker (Linux) : installer Ollama depuis https://ollama.com/download, puis `ollama pull qwen2.5:3b`.
Ollama écoute par défaut sur `127.0.0.1:11434` ; ne l'ouvrez pas sur Internet.

## Configuration du backend (`backend/.env`)

```sh
AI_BASE_URL=http://localhost:11434/v1
AI_MODEL=qwen2.5:3b
# AI_TIMEOUT_MS=120000
```

Sans ces variables, l'assistant est simplement indisponible (le reste de MedTrack fonctionne normalement).
Tout moteur exposant l'API « compatible OpenAI » (`/v1/chat/completions`) convient : Ollama, llama.cpp server, vLLM.

## Ressources

| Modèle | Mémoire vive | Remarque |
|---|---|---|
| `qwen2.5:3b` | ~4 Go | sans carte graphique, réponse en 10 à 40 s |
| `qwen2.5:7b` | ~8 Go | meilleure qualité, plus lent sans carte graphique |

Le modèle se charge au premier appel (quelques secondes de plus) puis reste en mémoire 30 minutes.

## Garanties

- Lecture seule : l'assistant n'a aucun moyen de modifier une ordonnance ou le dossier.
- Équipe soignante uniquement (médecin traitant, stagiaire affecté, psychologue relié), jamais le patient.
- Consentement facultatif du patient (« Assistant d'IA de l'équipe soignante »), révocable depuis son profil.
- Données pseudonymisées : tranche d'âge, sexe, données cliniques structurées, durées relatives. Ni nom, ni contact, ni code, ni date exacte, ni texte libre. Un contrôle bloque l'envoi si une donnée identifiante apparaît.
- Chaque demande est tracée dans le journal d'audit (auteur, patient, modèle, empreinte des données envoyées).
