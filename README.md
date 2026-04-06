# WhatsApp Auto Reply (20s + Ollama/MiniMax)

Bot WhatsApp qui repond automatiquement seulement si l'utilisateur n'a pas repondu dans les 20 secondes.

## Regles implantees

- Detecte les nouveaux messages entrants via `whatsapp-web.js`
- Ignore les messages envoyes par vous-meme (`message.fromMe`)
- Ignore les messages qui ne datent pas d'aujourd'hui
- Attend 20 secondes apres reception
- Verifie les 10 derniers messages du chat
- Anti-doublon: maximum 1 reponse automatique par message entrant
- Si aucune reponse utilisateur detectee, genere une reponse avec Ollama (MiniMax) puis envoie
- Si une reponse est detectee, ne fait rien
- Persona: majordome personnel de Monsieur Zayd
- Ecriture Obsidian autorisee uniquement dans `ZedVault/Journal` via commande `/journal ...`

## Installation

```bash
npm install
```

## Configuration

1. Copier `.env.example` vers `.env`
2. Configurer Ollama:

```env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=minimax-m2.5:cloud
ZEDVAULT_PATH=C:\path\to\ZedVault
JOURNAL_DIR_NAME=Journal
```

3. Assurez-vous qu'Ollama est lance et que le modele MiniMax est disponible.
4. Remplacez `ZEDVAULT_PATH` par le chemin reel de votre vault Obsidian `ZedVault`.

## Lancement

```bash
npm start
```

Au premier lancement, scannez le QR code dans le terminal.

## Commande Journal

Depuis WhatsApp, envoyez:

```text
/journal contenu de la note
```

Le bot ecrira un fichier `.md` uniquement dans `ZedVault/Journal`.
