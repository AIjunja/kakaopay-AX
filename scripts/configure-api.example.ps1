# Copy only the lines you need into your own terminal session.
# Never commit or paste real secrets into source files, fixtures, logs, or chat.

$env:OPENAI_API_KEY = '<your-openai-api-key>'
$env:OPENAI_MODEL = 'gpt-5.6-luna'
$env:OPENAI_TIMEOUT_SECONDS = '20'

# Optional official market-data provider. Market-data endpoints only;
# this prototype never calls Toss account or order endpoints.
$env:MARKET_DATA_PROVIDER = 'toss'
$env:TOSSINVEST_CLIENT_ID = '<your-tossinvest-client-id>'
$env:TOSSINVEST_CLIENT_SECRET = '<your-tossinvest-client-secret>'

.\scripts\start-demo.ps1
