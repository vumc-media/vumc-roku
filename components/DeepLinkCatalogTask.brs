sub init()
    m.top.functionName = "resolveDeepLink"
end sub

sub resolveDeepLink()
    requestedId = m.top.contentId
    if requestedId = invalid or requestedId = "" then return
    ' Keep the original stable R2 GUID certification path. Cloudflare Stream UID links
    ' resolve against the current chronological latest feed as an additional path.
    item = invalid
    if Len(requestedId) = 32 then item = resolveRecentRecording(requestedId)
    if item = invalid then item = resolveArchiveRecording(requestedId)
    if item = invalid and Len(requestedId) <> 32 then item = resolveRecentRecording(requestedId)
    if item <> invalid then m.top.result = item
end sub

function resolveArchiveRecording(requestedId as String) as Dynamic
    transfer = CreateObject("roUrlTransfer")
    transfer.SetUrl("https://vumc-video-catalog.versaillesumcworshipteam.workers.dev/videos.xml")
    transfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.InitClientCertificates()
    body = transfer.GetToString()
    if body = invalid or body = "" then return invalid
    rss = CreateObject("roXMLElement")
    if not rss.Parse(body) then return invalid
    channels = rss.GetNamedElements("channel")
    if channels.Count() = 0 then return invalid
    for each entry in channels[0].GetNamedElements("item")
        ids = entry.GetNamedElements("guid")
        if ids.Count() = 0 then continue for
        guid = ids[0].GetText()
        if guid <> requestedId then continue for
        media = entry.GetNamedElements("media:content")
        if media.Count() = 0 then continue for
        attributes = media[0].GetAttributes()
        if attributes = invalid or attributes.url = invalid or attributes.url = "" then continue for
        item = CreateObject("roSGNode", "ContentNode")
        item.id = guid
        titles = entry.GetNamedElements("title")
        if titles.Count() > 0 then item.title = titles[0].GetText()
        item.url = attributes.url
        item.streamFormat = "mp4"
        if Instr(1,LCase(item.url),".m3u8") > 0 then item.streamFormat = "hls"
        thumbnails = entry.GetNamedElements("media:thumbnail")
        if thumbnails.Count() > 0
            poster = thumbnails[0].GetAttributes()
            if poster <> invalid and poster.url <> invalid then item.hdPosterUrl = poster.url
        end if
        return item
    end for
    return invalid
end function

function resolveRecentRecording(requestedId as String) as Dynamic
    transfer = CreateObject("roUrlTransfer")
    transfer.SetUrl("https://vumc-roku-status.versaillesumcworshipteam.workers.dev/latest")
    transfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.InitClientCertificates()
    body = transfer.GetToString()
    if body = invalid or body = "" then return invalid
    data = ParseJson(body)
    if data = invalid or data.latestServices = invalid then return invalid
    latest = data.latestServices
    recordings = latest.services
    if recordings = invalid
        recordings = []
        if latest.traditional <> invalid then recordings.Push(latest.traditional)
        if latest.contemporary <> invalid then recordings.Push(latest.contemporary)
    end if
    for each recording in recordings
        if recording = invalid then continue for
        if recording.uid <> requestedId and recording.id <> requestedId then continue for
        url = recording.hls
        if url = invalid or url = "" then url = recording.url
        if url = invalid or url = "" then continue for
        item = CreateObject("roSGNode", "ContentNode")
        item.id = requestedId
        item.title = "Worship Service"
        if recording.title <> invalid then item.title = recording.title
        item.url = url
        item.streamFormat = "hls"
        if recording.streamFormat <> invalid and recording.streamFormat <> "" then item.streamFormat = recording.streamFormat
        if recording.thumbnail <> invalid and recording.thumbnail <> "" then item.hdPosterUrl = recording.thumbnail
        trimSeconds = 0
        if recording.startAtSeconds <> invalid and recording.startAtSeconds > 0 then trimSeconds = Int(recording.startAtSeconds)
        item.AddFields({startAtSeconds:trimSeconds})
        return item
    end for
    return invalid
end function
