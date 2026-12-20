import {
    Button,
    CloseButton,
    Flex,
    Modal,
    ModalBody,
    ModalCloseButton,
    ModalContent,
    ModalFooter,
    ModalHeader,
    ModalOverlay,
    SystemStyleObject,
    Textarea,
    useToast,
} from '@chakra-ui/react';
import { RmgAppClip, RmgAutoComplete, RmgLabel, RmgLineBadge } from '@railmapgen/rmg-components';
import { MonoColour } from '@railmapgen/rmg-palette-resources';
import { nanoid } from 'nanoid';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { defaultMasterTransform, MasterParam } from '../../constants/master';
import { getContrastingColor, getRandomHexColor } from '../../util/color';
import { getMasterNodeTypes } from '../../util/graph';

const RMP_MASTER_CHANNEL_NAME = 'RMP_MASTER_CHANNEL';
const RMP_MASTER_CHANNEL_POST = 'MASTER_POST';

interface MasterTypeList {
    id: string;
    value: string;
    param: MasterParam | null;
    bg: `#${string}`;
    fg: MonoColour;
}

const defaultMasterSelected: MasterTypeList = {
    id: 'null',
    value: '',
    param: null,
    bg: '#000000',
    fg: MonoColour.white,
};

export const isSupportedMasterVersion = (version: unknown) => {
    return typeof version === 'number' && version >= 2 && version <= 4;
};

export const filterMasterTypeItem = (query: string, item: Pick<MasterTypeList, 'id' | 'value'>) => {
    const normalized = query.trim().toLowerCase();
    return item.id.toLowerCase().includes(normalized) || item.value.toLowerCase().includes(normalized);
};

export const normalizeImportedMasterParam = (raw: Record<string, any>): MasterParam => {
    const cloned = structuredClone(raw);
    const rid = cloned.id ? cloned.id : cloned.randomId;
    const hex = cloned.labelColorBg ?? getRandomHexColor();
    const fg = cloned.labelColorBg && cloned.labelColorFg ? cloned.labelColorFg : getContrastingColor(hex);
    return {
        randomId: rid,
        label: cloned.label ?? rid,
        labelColorBg: hex,
        labelColorFg: fg,
        nodeType: cloned.nodeType ?? cloned.type,
        transform: structuredClone(cloned.transform ?? defaultMasterTransform),
        svgs: structuredClone(cloned.svgs ?? []),
        components: structuredClone(cloned.components ?? []),
        color: cloned.color ? structuredClone(cloned.color) : undefined,
        core: cloned.core,
        version: cloned.version,
    };
};

export const buildMasterImportClipUrl = (source: 'DESIGNER' | 'GALLERY', requestId: string) =>
    source === 'DESIGNER'
        ? `/rmp-designer/?requestId=${encodeURIComponent(requestId)}#/export`
        : `/rmp-gallery/?tabId=designer&master=import&requestId=${encodeURIComponent(requestId)}`;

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

export const MasterImport = (props: {
    isOpen: boolean;
    onClose: () => void;
    onSubmit: (param: MasterParam) => void;
}) => {
    const { isOpen, onClose, onSubmit } = props;
    const { t } = useTranslation();
    const graph = React.useRef(window.graph);
    const toast = useToast();
    const onSubmitRef = React.useRef(onSubmit);
    const onCloseRef = React.useRef(onClose);
    onSubmitRef.current = onSubmit;
    onCloseRef.current = onClose;

    const [list, setList] = React.useState<MasterTypeList[]>([]);
    const [selectedParam, setSelectedParam] = React.useState<MasterTypeList>(defaultMasterSelected);
    const [param, setParam] = React.useState('');
    const [useTextarea, setUseTextarea] = React.useState(false);
    const [textareaInvalid, setTextareaInvalid] = React.useState(false);

    const [appClipType, setAppClipType] = React.useState<'DESIGNER' | 'GALLERY'>('DESIGNER');
    const [appClipOpen, setAppClipOpen] = React.useState(false);
    const [appClipRequestId, setAppClipRequestId] = React.useState<string | null>(null);

    React.useEffect(() => {
        if (isOpen) {
            setParam('');
            setTextareaInvalid(false);
            setSelectedParam(defaultMasterSelected);
            setUseTextarea(false);
            setList(
                getMasterNodeTypes(graph.current)
                    .filter(p => p.randomId)
                    .map(p => {
                        return {
                            id: p.randomId!,
                            value: p.label! ?? p.randomId,
                            param: p,
                            bg: p.labelColorBg ?? defaultMasterSelected.bg,
                            fg: p.labelColorFg ?? defaultMasterSelected.fg,
                        };
                    })
            );
        } else {
            setAppClipOpen(false);
            setAppClipRequestId(null);
        }
    }, [isOpen]);

    const applyImportedParam = React.useCallback(
        (raw: Record<string, any>) => {
            const masterParam = normalizeImportedMasterParam(raw);
            if (!isSupportedMasterVersion(masterParam.version)) {
                toast({
                    title: t('Unsupported configuration!'),
                    status: 'error' as const,
                    duration: 9000,
                    isClosable: true,
                });
                return false;
            }
            onSubmitRef.current(masterParam);
            onCloseRef.current();
            return true;
        },
        [t, toast]
    );

    const handleApply = () => {
        try {
            const raw = selectedParam.param ?? JSON.parse(param);
            applyImportedParam(raw);
        } catch {
            setTextareaInvalid(true);
        }
    };

    React.useEffect(() => {
        if (!isOpen || !appClipOpen || typeof BroadcastChannel === 'undefined') return;

        const channel = new BroadcastChannel(RMP_MASTER_CHANNEL_NAME);
        const handleMaster = (e: MessageEvent) => {
            const { event, data, requestId } = (e.data ?? {}) as {
                event?: string;
                data?: unknown;
                requestId?: string;
            };
            if (event !== RMP_MASTER_CHANNEL_POST) return;
            if (typeof data !== 'string' || data.length === 0) return;
            if (requestId && appClipRequestId && requestId !== appClipRequestId) return;

            setAppClipOpen(false);
            setAppClipRequestId(null);
            try {
                applyImportedParam(JSON.parse(data));
            } catch {
                setTextareaInvalid(true);
            }
        };
        channel.addEventListener('message', handleMaster);
        return () => {
            channel.removeEventListener('message', handleMaster);
            channel.close();
        };
    }, [isOpen, appClipOpen, appClipRequestId, applyImportedParam]);

    const handleDesigner = () => {
        setAppClipType('DESIGNER');
        setAppClipRequestId(nanoid(8));
        setAppClipOpen(true);
    };
    const handleGallery = () => {
        setAppClipType('GALLERY');
        setAppClipRequestId(nanoid(8));
        setAppClipOpen(true);
    };

    const handleCloseAppClip = () => {
        setAppClipOpen(false);
        setAppClipRequestId(null);
    };

    const handleTextareaChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
        setTextareaInvalid(false);
        setParam(event.target.value);
        setSelectedParam(defaultMasterSelected);
    };

    const handleCompleteChange = (item: MasterTypeList) => {
        setSelectedParam(item);
        setUseTextarea(false);
        setParam('');
    };

    return (
        <>
            <Modal isOpen={isOpen} onClose={onClose} size="sm" scrollBehavior="inside">
                <ModalOverlay />
                <ModalContent>
                    <ModalHeader>{t('header.settings.procedures.masterManager.importTitle')}</ModalHeader>
                    <ModalCloseButton />

                    <ModalBody>
                        <RmgLabel label={t('header.settings.procedures.masterManager.importFrom')}>
                            <RmgAutoComplete
                                data={list}
                                displayHandler={item => (
                                    <RmgLineBadge
                                        name={item.value}
                                        fg={item.fg}
                                        bg={item.bg}
                                        title={`${item.value} (${item.id})`}
                                        sx={{
                                            display: 'inline-block',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                        }}
                                    />
                                )}
                                filter={filterMasterTypeItem}
                                value={selectedParam.value}
                                onChange={handleCompleteChange}
                            />
                        </RmgLabel>
                        <RmgLabel label={t('header.settings.procedures.masterManager.importOther')}>
                            <Flex direction="column" gap={2} mt={2} width="100%">
                                <Button width="100%" onClick={handleDesigner}>
                                    {t('RMP Designer')}
                                </Button>
                                <Button width="100%" onClick={handleGallery}>
                                    {t('RMP Gallery')}
                                </Button>
                                <Button width="100%" onClick={() => setUseTextarea(true)}>
                                    {t('header.settings.procedures.masterManager.importParam')}
                                </Button>
                            </Flex>
                            <Textarea
                                mt={2}
                                width="100%"
                                placeholder="qwq"
                                fontSize="sm"
                                fontFamily="monospace"
                                value={param}
                                hidden={!useTextarea}
                                onChange={handleTextareaChange}
                                isInvalid={textareaInvalid}
                            />
                        </RmgLabel>
                    </ModalBody>

                    <ModalFooter>
                        <Button colorScheme="blue" variant="outline" mr="1" onClick={onClose}>
                            {t('cancel')}
                        </Button>
                        <Button
                            colorScheme="blue"
                            variant="solid"
                            mr="1"
                            onClick={handleApply}
                            isDisabled={selectedParam.id === 'null' && param === ''}
                        >
                            {t('apply')}
                        </Button>
                    </ModalFooter>
                </ModalContent>
            </Modal>
            <MasterImportGalleryAppClip
                isOpen={appClipOpen}
                onClose={handleCloseAppClip}
                source={appClipType}
                requestId={appClipRequestId}
            />
        </>
    );
};

const MasterImportGalleryAppClip = (props: {
    isOpen: boolean;
    onClose: () => void;
    source: 'DESIGNER' | 'GALLERY';
    requestId: string | null;
}) => {
    const { isOpen, onClose, source, requestId } = props;
    const url = buildMasterImportClipUrl(source, requestId ?? '');

    return (
        <RmgAppClip isOpen={isOpen} onClose={onClose} size="full" sx={styles}>
            {isOpen && <iframe key={`${source}-${requestId ?? ''}`} src={url} />}
            <CloseButton onClick={onClose} position="fixed" top="5px" right="15px" />
        </RmgAppClip>
    );
};
