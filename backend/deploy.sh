#!/usr/bin/env bash
# Run only in the owner's Google Cloud Shell. No secrets go to Git or chat.
set -euo pipefail
PROJECT=rozliczenia-518620
REGION=europe-central2
SERVICE=rozliczenia-auth
SA=rozliczenia-auth
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
echo "Projekt: $PROJECT / region: $REGION. Cloud Run, Firestore, Secret Manager i kompilacja mają limity bezpłatne; przekroczenia mogą kosztować."
read -r -p "Wpisz TAK, aby utworzyć infrastrukturę w istniejącym koncie rozliczeniowym: " OK
[[ "$OK" = TAK ]] || exit 1
gcloud config set project "$PROJECT" >/dev/null
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com firestore.googleapis.com secretmanager.googleapis.com iam.googleapis.com --project="$PROJECT"
NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
EMAIL="$SA@$PROJECT.iam.gserviceaccount.com"
BUILDER="rozliczenia-build@$PROJECT.iam.gserviceaccount.com"
BASE="https://$SERVICE-$NUMBER.$REGION.run.app"
if ! gcloud firestore databases describe --database='(default)' --project="$PROJECT" >/dev/null 2>&1; then
  gcloud firestore databases create --database='(default)' --location="$REGION" --type=firestore-native --project="$PROJECT"
fi
for id in "$SA" rozliczenia-build; do
  gcloud iam service-accounts describe "$id@$PROJECT.iam.gserviceaccount.com" --project="$PROJECT" >/dev/null 2>&1 ||
    gcloud iam service-accounts create "$id" --display-name="$id" --project="$PROJECT"
done
gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$EMAIL" --role=roles/datastore.user --quiet >/dev/null
gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$BUILDER" --role=roles/run.builder --quiet >/dev/null
for name in GOOGLE_CLIENT_SECRET OWNER_EMAIL PAIRING_CODE ENCRYPTION_KEY; do
  secret="rozliczenia-$name"
  if ! gcloud secrets describe "$secret" --project="$PROJECT" >/dev/null 2>&1; then
    case "$name" in
      GOOGLE_CLIENT_SECRET) read -rs -p "Client secret istniejącego klienta OAuth (nie będzie wyświetlony): " value; echo;;
      OWNER_EMAIL) read -r -p "Twój adres Google używany przez Rozliczenia: " value;;
      PAIRING_CODE) read -rs -p "Ustal prywatny kod parowania (minimum 20 znaków; zapamiętaj go): " value; echo; [[ ${#value} -ge 20 ]] || { echo "Za krótki kod"; exit 1; };;
      ENCRYPTION_KEY) value="$(openssl rand -base64 32)";;
    esac
    [[ -n "$value" ]] || { echo "Brak wartości $name"; exit 1; }
    printf '%s' "$value" | gcloud secrets create "$secret" --replication-policy=automatic --data-file=- --project="$PROJECT"
    unset value
  fi
  gcloud secrets add-iam-policy-binding "$secret" --member="serviceAccount:$EMAIL" --role=roles/secretmanager.secretAccessor --project="$PROJECT" --quiet >/dev/null
done
# This is a public client identifier, not the client secret.
CLIENT_ID="$(grep -oE '[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com' "$ROOT/docs/config.js" | head -1)"
[[ -n "$CLIENT_ID" ]] || { echo "Missing public client ID"; exit 1; }
gcloud run deploy "$SERVICE" --source="$ROOT/backend" --region="$REGION" --project="$PROJECT" \
  --allow-unauthenticated --service-account="$EMAIL" --build-service-account="projects/$PROJECT/serviceAccounts/$BUILDER" \
  --min-instances=0 --max-instances=1 --cpu=1 --memory=256Mi --concurrency=10 --timeout=60 \
  --set-env-vars="GOOGLE_CLIENT_ID=$CLIENT_ID,BASE_URL=$BASE" \
  --set-secrets="GOOGLE_CLIENT_SECRET=rozliczenia-GOOGLE_CLIENT_SECRET:latest,OWNER_EMAIL=rozliczenia-OWNER_EMAIL:latest,PAIRING_CODE=rozliczenia-PAIRING_CODE:latest,ENCRYPTION_KEY=rozliczenia-ENCRYPTION_KEY:latest" --quiet
URL="$(gcloud run services describe "$SERVICE" --region="$REGION" --project="$PROJECT" --format='value(status.url)')"
if [[ "$URL" != "$BASE" ]]; then
  gcloud run services update "$SERVICE" --region="$REGION" --project="$PROJECT" --update-env-vars="BASE_URL=$URL" --quiet
fi
echo "Backend: $URL"
echo "Dodaj do istniejącego klienta OAuth Authorized redirect URI: $URL/oauth/callback"
curl --fail --silent --show-error "$URL/health"; echo
echo "Nie zmieniono GitHub Pages ani danych. Prześlij jedynie publiczny URL backendu do dalszej konfiguracji."
