import {
    Accordion,
    AccordionButton,
    AccordionIcon,
    AccordionItem,
    AccordionPanel,
    Box,
    Button,
    Checkbox,
    Flex,
    SystemStyleObject,
    Text,
    useColorModeValue,
} from '@chakra-ui/react';
import { LanguageCode } from '@railmapgen/rmg-translate';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { MdExpandLess, MdExpandMore } from 'react-icons/md';
import { getLinePathAndStyle, RuntimeMode, Theme } from '../../../constants/constants';
import { LinePathType, LineStyleType } from '../../../constants/lines';
import { MAX_MASTER_NODE_FREE } from '../../../constants/master';
import { MiscNodeType } from '../../../constants/nodes';
import { StationType } from '../../../constants/stations';
import { useRootDispatch, useRootSelector } from '../../../redux';
import {
    setShowOnlyFavorites,
    setToolsPanelExpansion,
    toggleFavoriteLineStyle,
    toggleFavoriteMiscNode,
    toggleFavoriteStation,
} from '../../../redux/app/app-slice';
import { setMode, setTheme } from '../../../redux/runtime/runtime-slice';
import { usePaletteTheme } from '../../../util/hooks';
import { canUseLineCombination, requiresSubscriptionForLinePath } from '../../../util/line-path-availability';
import SubscriptionBadge from '../../subscription-badge';
import { linePaths, lineStyles } from '../../svgs/lines/lines';
import miscNodes from '../../svgs/nodes/misc-nodes';
import stations from '../../svgs/stations/stations';
import ThemeButton from '../theme-button';
import FavoriteButton from './favorite-button';
import LearnHowToAdd from './learn-how-to-add';
import { localizedLineStyles, localizedMiscNodes, localizedStations } from './localized-order';
import { LineStyleLeftIcon } from './line-style-left-icon';

const buttonStyle: SystemStyleObject = {
    borderRadius: 0,
    justifyContent: 'flex-start',
    p: 0,
    w: '100%',
    h: 10,
    _focus: { boxShadow: 'none' },
};

// Keep the label and badge adjacent while the tool still owns the rest of its row.
const badgedButtonStyle: SystemStyleObject = {
    ...buttonStyle,
    w: 'auto',
    position: 'static',
    _before: { content: '""', position: 'absolute', inset: 0, zIndex: -1, bg: 'inherit' },
};

const accordionButtonStyle: SystemStyleObject = {
    p: 2.5,
    h: 10,
};

const accordionPanelStyle: SystemStyleObject = {
    p: 0,
    display: 'flex',
    flexDirection: 'column',
};

const selectIcon = (
    <svg viewBox="0 0 24 24" height={40} width={40} focusable={false}>
        <rect x="6" y="6" width="12" height="12" rx="2" stroke="currentColor" strokeDasharray="2" fill="none" />
    </svg>
);

const EXPAND_ANIMATION_DURATION = 0.3; // in second
const MAX_VISIBLE_COUNT = 5;

const ToolsPanel = () => {
    const { i18n, t } = useTranslation();
    const dispatch = useRootDispatch();
    const { activeSubscriptions } = useRootSelector(state => state.account);
    const mapEnabled = useRootSelector(state => state.param.present.mapEnabled);
    const {
        preference: {
            toolsPanel: { expand: isToolsExpanded, showOnlyFavorites },
            favorites,
        },
    } = useRootSelector(state => state.app);
    const {
        mode,
        lastTool,
        count: { masters: masterNodesCount },
    } = useRootSelector(state => state.runtime);
    const bgColor = useColorModeValue('white', 'var(--chakra-colors-gray-800)');
    const availableLinePathTypes = Object.values(LinePathType);

    const handleThemeApplied = React.useCallback((theme: Theme) => {
        dispatch(setTheme(theme));
    }, []);
    const { theme, requestThemeChange } = usePaletteTheme({ onThemeApplied: handleThemeApplied });

    // text should only be appended after the expansion animation is complete
    const [isTextShown, setIsTextShown] = React.useState(isToolsExpanded);
    const handleExpand = () => {
        if (isToolsExpanded) setIsTextShown(false);
        else setTimeout(() => setIsTextShown(true), (EXPAND_ANIMATION_DURATION + 0.02) * 1000);
        dispatch(setToolsPanelExpansion(!isToolsExpanded));
    };

    const handleStation = (type: StationType) => dispatch(setMode(`station-${type}`));

    const handleLine = (pathType: LinePathType) => {
        let { style: currentStyle } = getLinePathAndStyle(mode);
        // When user click the background and mode becomes 'free', we try to recover last used style.
        if (!currentStyle && lastTool) currentStyle = getLinePathAndStyle(lastTool as RuntimeMode).style;
        if (currentStyle && canUseLineCombination(pathType, currentStyle, mapEnabled, activeSubscriptions.RMP_CLOUD)) {
            dispatch(setMode(`line-${pathType}/${currentStyle}`));
            return;
        }
        if (
            currentStyle === LineStyleType.SingleColor ||
            !canUseLineCombination(pathType, LineStyleType.SingleColor, mapEnabled, activeSubscriptions.RMP_CLOUD)
        ) {
            return;
        }
        dispatch(setMode(`line-${pathType}/${LineStyleType.SingleColor}`));
    };
    const handleLineStyle = (styleType: LineStyleType) => {
        let { path: currentPath } = getLinePathAndStyle(mode);
        // When user click the background and mode becomes 'free', we try to recover last used path.
        if (!currentPath && lastTool) currentPath = getLinePathAndStyle(lastTool as RuntimeMode).path;
        // If current path is incompatible, use the first permitted path for this style.
        const newPath =
            currentPath && canUseLineCombination(currentPath, styleType, mapEnabled, activeSubscriptions.RMP_CLOUD)
                ? currentPath
                : availableLinePathTypes.find(
                      pathType =>
                          pathType !== currentPath &&
                          canUseLineCombination(pathType, styleType, mapEnabled, activeSubscriptions.RMP_CLOUD)
                  );
        if (!newPath) return;
        dispatch(setMode(`line-${newPath}/${styleType}`));
    };

    const handleMiscNode = (type: MiscNodeType) => dispatch(setMode(`misc-node-${type}`));

    const { path: currentPath, style: currentStyle } = getLinePathAndStyle(mode);
    const isMasterDisabled = !activeSubscriptions.RMP_CLOUD && masterNodesCount + 1 > MAX_MASTER_NODE_FREE;

    // Filter logic: only show items that are favorited when showOnlyFavorites is true
    // Handle error cases: filter out any IDs that don't exist in the current data
    // Note: All line paths are always shown regardless of favorites filter

    const getFilteredLineStyles = React.useCallback(() => {
        const allStyles = localizedLineStyles[i18n.language as LanguageCode] ?? localizedLineStyles.en ?? [];
        if (!showOnlyFavorites) return allStyles;
        return allStyles.filter(styleType => favorites.lineStyles.includes(styleType));
    }, [showOnlyFavorites, favorites.lineStyles, i18n.language]);

    const getFilteredStations = React.useCallback(() => {
        const allStations = localizedStations[i18n.language as LanguageCode] ?? localizedStations.en ?? [];
        if (!showOnlyFavorites) return allStations;
        return allStations.filter(type => favorites.stations.includes(type));
    }, [showOnlyFavorites, favorites.stations, i18n.language]);

    const getFilteredMiscNodes = React.useCallback(() => {
        const allMiscNodes = localizedMiscNodes[i18n.language as LanguageCode] ?? localizedMiscNodes.en ?? [];
        if (!showOnlyFavorites) return allMiscNodes;
        return allMiscNodes.filter(type => favorites.miscNodes.includes(type));
    }, [showOnlyFavorites, favorites.miscNodes, i18n.language]);

    return (
        <Flex
            flexShrink="0"
            direction="column"
            width={isToolsExpanded ? 450 : 10}
            maxWidth="100%"
            height="100%"
            bg={bgColor}
            zIndex="5"
            transition={`width ${EXPAND_ANIMATION_DURATION}s ease-in-out`}
        >
            <Button
                aria-label={t('Menu')}
                leftIcon={
                    isTextShown ? (
                        <MdExpandMore size={40} transform="rotate(90)" />
                    ) : (
                        <MdExpandLess size={40} transform="rotate(90)" />
                    )
                }
                onClick={handleExpand}
                sx={buttonStyle}
            >
                {isTextShown ? t('panel.tools.showLess') : undefined}
            </Button>

            {isTextShown && (
                <Checkbox
                    isChecked={showOnlyFavorites}
                    onChange={e => dispatch(setShowOnlyFavorites(e.target.checked))}
                    px={4}
                    py={2}
                    spacing={5}
                >
                    {t('panel.tools.showOnlyFavorites')}
                </Checkbox>
            )}

            <Flex className="tools" overflow="auto">
                <Accordion width="100%" allowMultiple defaultIndex={[0, 2, 3]}>
                    <Flex w="100%" align="stretch">
                        <Box
                            w="4px"
                            bg={mode === 'select' ? 'blue.500' : 'transparent'}
                            transition="background-color 0.2s"
                        />
                        <Button
                            aria-label={t('panel.tools.select')}
                            leftIcon={selectIcon}
                            onClick={() => dispatch(setMode(mode === 'select' ? 'free' : 'select'))}
                            variant={mode === 'select' ? 'solid' : 'ghost'}
                            sx={buttonStyle}
                            flex={1}
                        >
                            {isTextShown ? t('panel.tools.select') : undefined}
                        </Button>
                    </Flex>
                    <AccordionItem>
                        <AccordionButton sx={accordionButtonStyle} hidden={showOnlyFavorites}>
                            {isTextShown && (
                                <Box as="span" flex="1" textAlign="left">
                                    {t('panel.tools.section.lineDrawing')}
                                </Box>
                            )}
                            <AccordionIcon />
                        </AccordionButton>
                        <AccordionPanel sx={accordionPanelStyle}>
                            <Flex>
                                <ThemeButton theme={theme} onClick={requestThemeChange} />
                                <Text fontWeight="600" pl="3" alignSelf="center">
                                    {isTextShown ? t('color') : undefined}
                                </Text>
                            </Flex>

                            {availableLinePathTypes.map(type => {
                                const isProLinePath = requiresSubscriptionForLinePath(type, mapEnabled);
                                const canUseCurrentStyle =
                                    !!currentStyle &&
                                    canUseLineCombination(
                                        type,
                                        currentStyle,
                                        mapEnabled,
                                        activeSubscriptions.RMP_CLOUD
                                    );
                                const isLinePathDisabled =
                                    !canUseCurrentStyle &&
                                    (currentStyle === LineStyleType.SingleColor ||
                                        !canUseLineCombination(
                                            type,
                                            LineStyleType.SingleColor,
                                            mapEnabled,
                                            activeSubscriptions.RMP_CLOUD
                                        ));

                                return (
                                    <Flex key={type} w="100%" align="stretch" position="relative" isolation="isolate">
                                        <Box
                                            w="4px"
                                            bg={currentPath === type ? 'blue.500' : 'transparent'}
                                            transition="background-color 0.2s"
                                        />
                                        <Button
                                            aria-label={t(linePaths[type].metadata.displayName)}
                                            leftIcon={linePaths[type].icon}
                                            onClick={() => handleLine(type)}
                                            variant={currentPath === type ? 'solid' : 'ghost'}
                                            isDisabled={isLinePathDisabled}
                                            sx={isTextShown && isProLinePath ? badgedButtonStyle : buttonStyle}
                                            flex={isTextShown && isProLinePath ? '0 1 auto' : 1}
                                        >
                                            {isTextShown ? t(linePaths[type].metadata.displayName) : undefined}
                                        </Button>
                                        {isTextShown && isProLinePath && (
                                            <SubscriptionBadge
                                                subscription="RMP_CLOUD"
                                                gate="line_path_policy"
                                                ml="1"
                                                mr="auto"
                                                alignSelf="center"
                                            />
                                        )}
                                    </Flex>
                                );
                            })}

                            <Flex w="100%" align="stretch">
                                <Box
                                    w="4px"
                                    bg={mode === `misc-node-${MiscNodeType.Virtual}` ? 'blue.500' : 'transparent'}
                                    transition="background-color 0.2s"
                                />
                                <Button
                                    aria-label={t(miscNodes[MiscNodeType.Virtual].metadata.displayName)}
                                    leftIcon={miscNodes[MiscNodeType.Virtual].icon}
                                    onClick={() => handleMiscNode(MiscNodeType.Virtual)}
                                    variant={mode === `misc-node-${MiscNodeType.Virtual}` ? 'solid' : 'ghost'}
                                    sx={buttonStyle}
                                    flex={1}
                                >
                                    {isTextShown ? t(miscNodes[MiscNodeType.Virtual].metadata.displayName) : undefined}
                                </Button>
                            </Flex>
                        </AccordionPanel>
                    </AccordionItem>

                    <AccordionItem>
                        <AccordionButton
                            sx={accordionButtonStyle}
                            hidden={showOnlyFavorites && getFilteredLineStyles().length <= MAX_VISIBLE_COUNT}
                        >
                            {isTextShown && (
                                <Box as="span" flex="1" textAlign="left">
                                    {t('panel.tools.section.lineStyles')}
                                </Box>
                            )}
                            <AccordionIcon />
                        </AccordionButton>
                        <AccordionPanel sx={accordionPanelStyle}>
                            {getFilteredLineStyles().map(styleType => (
                                <Flex key={styleType} w="100%" align="stretch" position="relative" isolation="isolate">
                                    <Box
                                        w="4px"
                                        bg={currentStyle === styleType ? 'blue.500' : 'transparent'}
                                        transition="background-color 0.2s"
                                    />
                                    <Button
                                        aria-label={t(lineStyles[styleType].metadata.displayName)}
                                        leftIcon={<LineStyleLeftIcon style={styleType} />}
                                        onClick={() => handleLineStyle(styleType)}
                                        variant={currentStyle === styleType ? 'solid' : 'ghost'}
                                        isDisabled={
                                            !availableLinePathTypes.some(pathType =>
                                                canUseLineCombination(
                                                    pathType,
                                                    styleType,
                                                    mapEnabled,
                                                    activeSubscriptions.RMP_CLOUD
                                                )
                                            )
                                        }
                                        sx={
                                            isTextShown && lineStyles[styleType].isPro ? badgedButtonStyle : buttonStyle
                                        }
                                        flex={isTextShown && lineStyles[styleType].isPro ? '0 1 auto' : 1}
                                    >
                                        {isTextShown ? t(lineStyles[styleType].metadata.displayName) : undefined}
                                    </Button>
                                    {isTextShown && !!lineStyles[styleType].isPro && (
                                        <SubscriptionBadge
                                            subscription="RMP_CLOUD"
                                            gate="line_style"
                                            ml="1"
                                            mr="auto"
                                            alignSelf="center"
                                        />
                                    )}
                                    {isTextShown && (
                                        <FavoriteButton
                                            isFavorite={favorites.lineStyles.includes(styleType)}
                                            onToggle={() => dispatch(toggleFavoriteLineStyle(styleType))}
                                            ariaLabel={`favorite-${styleType}`}
                                        />
                                    )}
                                </Flex>
                            ))}

                            {!showOnlyFavorites && <LearnHowToAdd type="line-styles" expand={isTextShown} />}
                        </AccordionPanel>
                    </AccordionItem>

                    <AccordionItem>
                        <AccordionButton
                            sx={accordionButtonStyle}
                            hidden={showOnlyFavorites && getFilteredStations().length <= MAX_VISIBLE_COUNT}
                        >
                            {isTextShown && (
                                <Box as="span" flex="1" textAlign="left">
                                    {t('panel.tools.section.stations')}
                                </Box>
                            )}
                            <AccordionIcon />
                        </AccordionButton>
                        <AccordionPanel sx={accordionPanelStyle}>
                            {getFilteredStations().map(type => (
                                <Flex key={type} w="100%" align="stretch">
                                    <Box
                                        w="4px"
                                        bg={mode === `station-${type}` ? 'blue.500' : 'transparent'}
                                        transition="background-color 0.2s"
                                    />
                                    <Button
                                        aria-label={t(stations[type].metadata.displayName)}
                                        leftIcon={stations[type].icon}
                                        onClick={() => handleStation(type)}
                                        variant={mode === `station-${type}` ? 'solid' : 'ghost'}
                                        sx={buttonStyle}
                                        flex={1}
                                    >
                                        {isTextShown ? t(stations[type].metadata.displayName) : undefined}
                                    </Button>
                                    {isTextShown && (
                                        <FavoriteButton
                                            isFavorite={favorites.stations.includes(type)}
                                            onToggle={() => dispatch(toggleFavoriteStation(type))}
                                            ariaLabel={`favorite-${type}`}
                                        />
                                    )}
                                </Flex>
                            ))}
                            {!showOnlyFavorites && <LearnHowToAdd type="station" expand={isTextShown} />}
                        </AccordionPanel>
                    </AccordionItem>

                    <AccordionItem>
                        <AccordionButton
                            sx={accordionButtonStyle}
                            hidden={showOnlyFavorites && getFilteredMiscNodes().length + 1 <= MAX_VISIBLE_COUNT}
                        >
                            {isTextShown && (
                                <Box as="span" flex="1" textAlign="left">
                                    {t('panel.tools.section.miscellaneousNodes')}
                                </Box>
                            )}
                            <AccordionIcon />
                        </AccordionButton>
                        <AccordionPanel sx={accordionPanelStyle}>
                            {getFilteredMiscNodes().map(type => (
                                <Flex key={type} w="100%" align="stretch" position="relative" isolation="isolate">
                                    <Box
                                        w="4px"
                                        bg={mode === `misc-node-${type}` ? 'blue.500' : 'transparent'}
                                        transition="background-color 0.2s"
                                    />
                                    <Button
                                        aria-label={t(miscNodes[type].metadata.displayName)}
                                        leftIcon={miscNodes[type].icon}
                                        onClick={() => handleMiscNode(type)}
                                        variant={mode === `misc-node-${type}` ? 'solid' : 'ghost'}
                                        sx={
                                            isTextShown && type === MiscNodeType.Master
                                                ? badgedButtonStyle
                                                : buttonStyle
                                        }
                                        flex={isTextShown && type === MiscNodeType.Master ? '0 1 auto' : 1}
                                    >
                                        {isTextShown ? t(miscNodes[type].metadata.displayName) : undefined}
                                    </Button>
                                    {isTextShown && type === MiscNodeType.Master && (
                                        <SubscriptionBadge
                                            subscription="RMP_CLOUD"
                                            gate="master_node"
                                            description={t('subscription.masterLimit', {
                                                count: MAX_MASTER_NODE_FREE,
                                            })}
                                            ml="1"
                                            mr="auto"
                                            alignSelf="center"
                                        />
                                    )}
                                    {isTextShown && (
                                        <FavoriteButton
                                            isFavorite={favorites.miscNodes.includes(type)}
                                            onToggle={() => dispatch(toggleFavoriteMiscNode(type))}
                                            ariaLabel={`favorite-${type}`}
                                        />
                                    )}
                                </Flex>
                            ))}
                            {!showOnlyFavorites && <LearnHowToAdd type="misc-node" expand={isTextShown} />}
                        </AccordionPanel>
                    </AccordionItem>
                </Accordion>
            </Flex>
        </Flex>
    );
};

export default ToolsPanel;
