sub init()
    m.top.functionName = "checkLiveStreams"
end sub

sub checkLiveStreams()
    transfer = CreateObject("roUrlTransfer")
    transfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.InitClientCertificates()
    transfer.SetUrl("https://vumc-roku-status.versaillesumcworshipteam.workers.dev/status")
    transfer.EnableEncodings(true)
    body = transfer.GetToString()
    if body = invalid or body = ""
        m.top.result = {live:false, error:"Status service unavailable"}
        return
    end if
    data = ParseJson(body)
    if data = invalid or data.live = invalid
        m.top.result = {live:false, error:"Invalid status response"}
        return
    end if
    choices = []
    if data.live.choices <> invalid
        for each choice in data.live.choices
            if choice <> invalid and choice.url <> invalid and choice.url <> ""
                title = "Live Worship"
                if choice.title <> invalid and choice.title <> "" then title = choice.title
                choices.Push({title:title,url:choice.url})
            end if
        end for
    else
        ' Worker v66.1 compatibility.
        for each key in ["traditional","contemporary"]
            service = data.live[key]
            if service <> invalid and service.live = true and service.hls <> invalid and service.hls <> ""
                title = "Live Worship"
                if service.name <> invalid and service.name <> "" then title = service.name
                choices.Push({title:title,url:service.hls})
            end if
        end for
    end if
    nextTitle = ""
    nextTime = ""
    nextStartsAt = ""
    if data.calendar <> invalid and data.calendar.nextService <> invalid
        nextTitle = data.calendar.nextService.name
        nextTime = data.calendar.nextService.displayTime
        nextStartsAt = data.calendar.nextService.startsAt
    end if
    m.top.result = {live:choices.Count()>0, choices:choices, nextTitle:nextTitle, nextTime:nextTime, nextStartsAt:nextStartsAt}
end sub
