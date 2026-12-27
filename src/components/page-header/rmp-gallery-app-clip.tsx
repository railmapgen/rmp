import { CloseButton, SystemStyleObject, useDisclosure } from '@chakra-ui/react';
import { RmgAppClip } from '@railmapgen/rmg-components';
import rmgRuntime from '@railmapgen/rmg-runtime';
import { MultiDirectedGraph } from 'graphology';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { EdgeAttributes, Events, GraphAttributes, NodeAttributes } from '../../constants/constants';
import { shared_work_endpoint } from '../../constants/server';
import { useRootDispatch, useRootSelector } from '../../redux';
import { replaceProject } from '../../redux/project-history';
import { pullServerImages, saveImagesFromParam } from '../../util/image';
import { RMPSave, upgrade } from '../../util/save';
import ConfirmOverwriteDialog from './confirm-overwrite-dialog';

const RMP_GALLERY_CHANNEL_NAME = 'RMP_GALLERY_CHANNEL';
const RMP_GALLERY_CHANNEL_EVENT = 'OPEN_TEMPLATE';
const RMP_GALLERY_CHANNEL_ACK_EVENT = 'OPEN_TEMPLATE_ACK';

const styles: SystemStyleObject = {
    h: '80%',
    w: '80%',

    '& iframe': {
        h: '100%',
        w: '100%',
    },

    '& div': {
        h: '100%',
        w: '100%',
    },
};

interface RmpGalleryAppClipProps {
    isOpen: boolean;
    onClose: () => void;
}

export default function RmpGalleryAppClip(props: RmpGalleryAppClipProps) {
    const { isOpen, onClose } = props;
    const { t } = useTranslation();
    const dispatch = useRootDispatch();
    const { isOpen: isConfirmOpen, onOpen: onConfirmOpen, onClose: onConfirmClose } = useDisclosure();
    const [workToLoad, setWorkToLoad] = React.useState<RMPSave | null>(null);
    const [versionToLoad, setVersionToLoad] = React.useState<number>(0);

    const {
        telemetry: { project: isAllowProjectTelemetry },
    } = useRootSelector(state => state.app);
    const isAllowAppTelemetry = rmgRuntime.isAllowAnalytics();

    const handleOpenWork = async (rmpSave: RMPSave) => {
        // works may be obsolete and require upgrades
        const { version, images, ...save } = JSON.parse(await upgrade(JSON.stringify(rmpSave))) as RMPSave;

        const nextGraph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
        nextGraph.import(save.graph);

        // save images to indexedDB if they exist
        if (Array.isArray(images) && images.length > 0) {
            await saveImagesFromParam(nextGraph, images);
        }

        const { svgViewBoxZoom, svgViewBoxMin } = save;
        dispatch(
            replaceProject({
                mapEnabled: save.mapEnabled,
                graph: nextGraph.export(),
                mapStyle: save.mapStyle,
                svgViewBoxZoom: typeof svgViewBoxZoom === 'number' ? svgViewBoxZoom : 100,
                svgViewBoxMin:
                    typeof svgViewBoxMin.x === 'number' && typeof svgViewBoxMin.y === 'number'
                        ? svgViewBoxMin
                        : { x: 0, y: 0 },
            })
        );

        // ensure all server images used in the graph are available in IndexedDB
        dispatch(pullServerImages());
    };

    const handleConfirmOpen = async () => {
        if (workToLoad) {
            await handleOpenWork(workToLoad);
        }
        onConfirmClose();
        setWorkToLoad(null);
    };

    const fetchAndApplyWork = async (id: string, host?: string) => {
        const urlPrefix = host ? `https://${host}` : '';
        let work: RMPSave | undefined;
        try {
            const rep = await fetch(`${urlPrefix}/rmp-gallery/resources/real_world/${id}.json`);
            if (rep.status === 200) {
                work = (await rep.json()) as RMPSave;
            }
        } catch {
            work = undefined;
        }
        if (work) {
            setWorkToLoad(work);
            setVersionToLoad(work.version);
            onConfirmOpen();

            if (isAllowAppTelemetry) {
                const data: { id: string; host?: string } = { id };
                if (isAllowProjectTelemetry && host) data.host = host;
                rmgRuntime.event(Events.IMPORT_WORK_FROM_GALLERY, data);
            }
            rmgRuntime.sendNotification({
                title: t('header.open.importOK', { id }),
                message: t('header.open.importOKContent'),
                type: 'success',
                duration: 9000,
            });
        } else {
            rmgRuntime.sendNotification({
                title: t('header.open.importFail', { id }),
                message: t('header.open.importFailContent'),
                type: 'error',
                duration: 9000,
            });
        }
    };

    const fetchAndApplyShare = async (s: string) => {
        try {
            const rep = await fetch(`${shared_work_endpoint}/${s}`);
            if (rep.status !== 200) {
                throw new Error(t('header.open.importFailContent'));
            }
            const work = (await rep.json()) as RMPSave;
            setWorkToLoad(work);
            setVersionToLoad(work.version);
            onConfirmOpen();

            if (isAllowAppTelemetry) {
                rmgRuntime.event(Events.IMPORT_WORK_FROM_SHARE, { share: s });
            }
            rmgRuntime.sendNotification({
                title: t('header.open.importOK', { id: s }),
                message: t('header.open.importOKContent'),
                type: 'success',
                duration: 9000,
            });
        } catch (e) {
            rmgRuntime.sendNotification({
                title: t('header.open.importFail', { id: s }),
                message: (e as Error).message,
                type: 'error',
                duration: 9000,
            });
        }
    };

    const loadWorkFromParam = (param: string) => {
        const firstDotIndex = param.indexOf('.');
        const id = firstDotIndex === -1 ? param : param.substring(0, firstDotIndex);
        const host = firstDotIndex === -1 ? undefined : param.substring(firstDotIndex + 1);
        if (host === 'org') fetchAndApplyShare(id);
        else fetchAndApplyWork(id, host);
    };

    // A one time url match to see if it is a work share link and apply the work if needed.
    //
    // Since rmt will pass all params in `searchParams` here,
    // e.g. https://railmapgen.github.io/?app=rmp&searchParams=id.hostname
    // we will split id and host name from it and `fetchAndApplyWork`.
    //
    // It's really ugly to have multiple search params in searchParams after `encodeURIComponent`,
    // so we are joining id and host by '.'.
    React.useEffect(() => {
        const url = new URL(window.location.href);
        const searchParams = url.searchParams;
        if (searchParams.size > 0) {
            const params = searchParams.keys().next()['value'] as string;
            loadWorkFromParam(params);
            // clear the search params in rmt, otherwise it will be preserved and re-imported every time
            rmgRuntime.updateAppMetadata({ search: '' });
        }
    }, []);

    // Instantiate per mount so React StrictMode cleanup does not close a shared module-level channel.
    React.useEffect(() => {
        const channel = new BroadcastChannel(RMP_GALLERY_CHANNEL_NAME);
        channel.onmessage = e => {
            const { event, data, requestId } = e.data ?? {};
            if (event === RMP_GALLERY_CHANNEL_EVENT && typeof data === 'string') {
                if (typeof requestId === 'string') {
                    channel.postMessage({ event: RMP_GALLERY_CHANNEL_ACK_EVENT, requestId });
                }
                loadWorkFromParam(data);
                onClose();
            }
        };
        return () => channel.close();
    }, []);

    return (
        <>
            <RmgAppClip isOpen={isOpen} onClose={onClose} size="full" sx={styles}>
                <iframe src="/rmp-gallery/" loading="lazy" />
                <CloseButton onClick={onClose} position="fixed" top="5px" right="15px" />
            </RmgAppClip>
            <ConfirmOverwriteDialog
                isOpen={isConfirmOpen}
                onClose={onConfirmClose}
                onConfirm={handleConfirmOpen}
                saveVersion={versionToLoad}
            />
        </>
    );
}
