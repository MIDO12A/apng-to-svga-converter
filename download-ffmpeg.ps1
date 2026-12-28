# Download FFmpeg Windows build
$url = "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip"
$output = "ffmpeg.zip"

Write-Host "Downloading FFmpeg..."
Invoke-WebRequest -Uri $url -OutFile $output

Write-Host "Extracting FFmpeg..."
Expand-Archive -Path $output -DestinationPath "." -Force

Write-Host "Done!"
