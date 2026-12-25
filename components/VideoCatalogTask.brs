sub init()
    m.top.functionName = "fetchCatalog"
end sub

function catalogText(entry as Object, tagName as String) as String
    nodes = entry.GetNamedElements(tagName)
    if nodes.Count() = 0 then return ""
    return nodes[0].GetText()
end function

function catalogMedia(entry as Object, tagName as String) as String
    nodes = entry.GetNamedElements(tagName)
    if nodes.Count() = 0 then return ""
    attrs = nodes[0].GetAttributes()
    if attrs = invalid or attrs.url = invalid then return ""
    return attrs.url
end function

sub fetchCatalog()
    root = CreateObject("roSGNode", "ContentNode")
    m.top.status = "error"
    transfer = CreateObject("roUrlTransfer")
    transfer.SetUrl("https://vumc-video-catalog.versaillesumcworshipteam.workers.dev/videos.xml")
    transfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.InitClientCertificates()
    transfer.EnableEncodings(true)
    body = transfer.GetToString()
    if body = invalid or body = ""
        m.top.videos = root
        return
    end if
    rss = CreateObject("roXMLElement")
    if not rss.Parse(body)
        m.top.videos = root
        return
    end if
    channels = rss.GetNamedElements("channel")
    if channels.Count() = 0
        m.top.videos = root
        return
    end if
    ' Organize by the server-provided series/category, not by worship style.
    ' Skip the duplicate Latest Stream row when the same archive item is listed in a series.
    folders = {}
    seen = {}
    allEntries = channels[0].GetNamedElements("item")
    for pass = 0 to 1
        for each entry in allEntries
            category = catalogText(entry, "category")
            isLatest = LCase(category) = "latest stream"
            if pass = 0 and isLatest then continue for
            if pass = 1 and not isLatest then continue for
            guid = catalogText(entry, "guid")
            url = catalogMedia(entry, "media:content")
            if url = "" or Left(LCase(url), 8) <> "https://" then continue for
            if guid = "" then guid = url
            if seen.DoesExist(guid) then continue for
            seen[guid] = true
            if category = "" or isLatest then category = "Other Worship Services"
            key = LCase(category)
            poster = catalogMedia(entry, "media:thumbnail")
            if not folders.DoesExist(key)
                folder = root.CreateChild("ContentNode")
                folder.title = category
                folder.id = key
                folder.hdPosterUrl = catalogMedia(entry, "vumc:seriesThumbnail")
                if folder.hdPosterUrl = "" then folder.hdPosterUrl = poster
                if folder.hdPosterUrl = "" then folder.hdPosterUrl = "pkg:/images/tile-library.png"
                folder.AddFields({cardColor:"0x165C85FF"})
                folders[key] = folder
            end if
            item = folders[key].CreateChild("ContentNode")
            item.id = guid
            title = catalogText(entry, "title")
            if title = "" then title = "Worship Service"
            item.title = title
            item.url = url
            item.streamFormat = "mp4"
            if Instr(1,LCase(url),".m3u8") > 0 then item.streamFormat = "hls"
            item.hdPosterUrl = poster
            item.shortDescriptionLine1 = catalogText(entry, "description")
        end for
    end for
    m.top.status = "connected"
    m.top.videos = root
end sub
